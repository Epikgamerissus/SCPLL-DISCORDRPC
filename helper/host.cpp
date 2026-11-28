// SCP: Legacy Laboratory - Discord status helper.
//
// A web page cannot talk to the Discord app, so the browser extension starts this small program
// (Chrome/Edge "native messaging": a 4-byte length followed by JSON on stdin/stdout) and tells it
// what to show. The helper passes that to the Discord desktop app over Discord's local pipe.
//
// It opens no network connections and reads or writes no files. When the browser closes the
// connection the helper exits, which also clears the status in Discord.
#include "../third_party/nlohmann/json.hpp"
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#else
#include <csignal>
#include <poll.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif
#endif
using json=nlohmann::json;
using Clock=std::chrono::steady_clock;

static const uint32_t MAX_BROWSER_MESSAGE=64*1024,MAX_DISCORD_FRAME=1024*1024;

// ---------- Discord's local pipe ----------
struct Pipe {
#ifdef _WIN32
 HANDLE h=INVALID_HANDLE_VALUE;
 bool isOpen()const{return h!=INVALID_HANDLE_VALUE;}
 // SECURITY_IDENTIFICATION: whatever owns the pipe may see who connected, but can never act as this user.
 bool open(const std::string&path){h=CreateFileA(path.c_str(),GENERIC_READ|GENERIC_WRITE,0,nullptr,OPEN_EXISTING,SECURITY_SQOS_PRESENT|SECURITY_IDENTIFICATION,nullptr);return isOpen();}
 void close(){if(isOpen()){CloseHandle(h);h=INVALID_HANDLE_VALUE;}}
 // Bytes waiting to be read, or -1 when the pipe is gone.
 long waiting(){DWORD n=0;return PeekNamedPipe(h,nullptr,0,nullptr,&n,nullptr)?long(n):-1;}
 long readSome(char*to,size_t want){DWORD n=0;if(!ReadFile(h,to,DWORD(want),&n,nullptr)&&GetLastError()!=ERROR_MORE_DATA)return -1;return long(n);}
 bool writeAll(const char*from,size_t size){while(size){DWORD n=0;if(!WriteFile(h,from,DWORD(size),&n,nullptr)||!n)return false;from+=n;size-=n;}return true;}
#else
 int fd=-1;
 bool isOpen()const{return fd>=0;}
 bool open(const std::string&path){
  sockaddr_un address{};address.sun_family=AF_UNIX;if(path.size()>=sizeof(address.sun_path))return false;
  std::memcpy(address.sun_path,path.c_str(),path.size()+1);fd=socket(AF_UNIX,SOCK_STREAM,0);if(fd<0)return false;
  if(connect(fd,reinterpret_cast<sockaddr*>(&address),sizeof(address))!=0){::close(fd);fd=-1;return false;}
  return true;}
 void close(){if(isOpen()){::close(fd);fd=-1;}}
 long waiting(){pollfd p{fd,POLLIN,0};int r=poll(&p,1,0);if(r<0)return -1;if(r==0)return 0;char c;return recv(fd,&c,1,MSG_PEEK|MSG_DONTWAIT)>0?1:-1;}
 long readSome(char*to,size_t want){ssize_t n=recv(fd,to,want,0);return n>0?long(n):-1;}
 bool writeAll(const char*from,size_t size){while(size){ssize_t n=send(fd,from,size,MSG_NOSIGNAL);if(n<=0)return false;from+=n;size-=size_t(n);}return true;}
#endif
};

// Where Discord listens. SCPLL_DISCORD_IPC replaces the location for the tests, so they never touch
// a real Discord; it carries nothing secret (only the status text travels over the pipe).
static std::vector<std::string> pipeBases(){
 if(const char*test=std::getenv("SCPLL_DISCORD_IPC");test&&*test)return {test};
#ifdef _WIN32
 return {"\\\\.\\pipe\\discord-ipc-"};
#else
 std::vector<std::string> out;const char*folders[]={std::getenv("XDG_RUNTIME_DIR"),std::getenv("TMPDIR"),std::getenv("TMP"),std::getenv("TEMP"),"/tmp"};
 for(const char*folder:folders){if(!folder||!*folder)continue;std::string base=folder;if(base.back()!='/')base+='/';
  for(const char*sub:{"","app/com.discordapp.Discord/","snap.discord/"})out.push_back(base+sub+"discord-ipc-");}
 return out;
#endif
}

// 1 = read, 0 = nothing arrived in time, -1 = pipe gone (or it stalled part-way through).
static int readExact(Pipe&pipe,char*to,size_t size,Clock::time_point until,bool started){
 size_t got=0;
 while(got<size){
  long waiting=pipe.waiting();if(waiting<0)return -1;
  if(waiting==0){if(Clock::now()>=until)return started||got?-1:0;std::this_thread::sleep_for(std::chrono::milliseconds(5));continue;}
  long n=pipe.readSome(to+got,std::min(size-got,size_t(waiting)));if(n<=0)return -1;got+=size_t(n);
 }
 return 1;
}
// Discord frames: int32 opcode, int32 length (little-endian), then JSON.
enum:int32_t{Handshake=0,Frame=1,Close=2,Ping=3,Pong=4};
static bool sendFrame(Pipe&pipe,int32_t op,const std::string&body){
 char head[8];uint32_t o=uint32_t(op),size=uint32_t(body.size());std::memcpy(head,&o,4);std::memcpy(head+4,&size,4);
 return pipe.writeAll(head,8)&&pipe.writeAll(body.data(),body.size());
}
static int readFrame(Pipe&pipe,int32_t&op,std::string&body,int waitMs){
 auto until=Clock::now()+std::chrono::milliseconds(waitMs);char head[8];
 int r=readExact(pipe,head,8,until,false);if(r!=1)return r;
 uint32_t o,size;std::memcpy(&o,head,4);std::memcpy(&size,head+4,4);if(size>MAX_DISCORD_FRAME)return -1;
 body.assign(size,'\0');if(size&&readExact(pipe,&body[0],size,until+std::chrono::seconds(2),true)!=1)return -1;
 op=int32_t(o);return 1;
}

// ---------- Text handling ----------
static std::string dump(const json&value){return value.dump(-1,' ',false,json::error_handler_t::replace);}
static std::string str(const json&object,const char*key){auto it=object.find(key);return it!=object.end()&&it->is_string()?it->get<std::string>():std::string();}
// Removes control characters and cuts the text to a number of characters (not bytes).
static std::string clip(const std::string&in,size_t maxChars){
 std::string out;size_t chars=0;
 for(size_t i=0;i<in.size();){
  unsigned char c=static_cast<unsigned char>(in[i]);size_t length=c<0x80?1:(c>>5)==6?2:(c>>4)==14?3:(c>>3)==30?4:0;
  if(!length||i+length>in.size())break;
  if(c<0x20||c==0x7f){i+=length;continue;}
  if(chars==maxChars)break;
  out.append(in,i,length);i+=length;chars++;
 }
 return out;
}
static std::string text(const json&object,const char*key,size_t maxChars){auto it=object.find(key);return it!=object.end()&&it->is_string()?clip(it->get_ref<const std::string&>(),maxChars):std::string();}
static bool whole(const json&value,int64_t low,int64_t high,int64_t&out){
 if(!value.is_number_integer())return false;
 if(value.is_number_unsigned()&&value.get<uint64_t>()>uint64_t(high))return false;
 out=value.get<int64_t>();return out>=low&&out<=high;
}
static bool validId(const std::string&id){return id.size()>=17&&id.size()<=20&&std::all_of(id.begin(),id.end(),[](unsigned char c){return c>='0'&&c<='9';});}
// An image is an art-asset name from the Discord application, or an https address. Never http or anything else.
static bool safeImage(const std::string&value){return !value.empty()&&(value.find(':')==std::string::npos||value.rfind("https://",0)==0);}

// Only the fields a game status needs are passed on, each checked and cut to Discord's limits.
// Anything else the extension (or something pretending to be it) sends is dropped.
static json clean(const json&in){
 json out=json::object();
 for(const char*key:{"details","state"}){auto value=text(in,key,128);if(value.size()>=2)out[key]=value;}
 if(auto t=in.find("timestamps");t!=in.end()&&t->is_object()){
  json times=json::object();
  for(const char*key:{"start","end"}){int64_t n;auto v=t->find(key);if(v!=t->end()&&whole(*v,1000000000000LL,99999999999999LL,n))times[key]=n;}   // milliseconds
  if(!times.empty())out["timestamps"]=times;
 }
 if(auto a=in.find("assets");a!=in.end()&&a->is_object()){
  json assets=json::object();
  for(const char*key:{"large_image","small_image"}){auto value=text(*a,key,256);if(safeImage(value))assets[key]=value;}
  for(const char*key:{"large_text","small_text"}){auto value=text(*a,key,128);if(value.size()>=2)assets[key]=value;}
  if(!assets.empty())out["assets"]=assets;
 }
 if(auto p=in.find("party");p!=in.end()&&p->is_object()){
  auto id=text(*p,"id",100);auto size=p->find("size");int64_t current,maximum;
  if(id.size()>=2&&size!=p->end()&&size->is_array()&&size->size()==2&&whole((*size)[1],1,1000,maximum)&&whole((*size)[0],1,maximum,current)){
   json party=json::object();party["id"]=id;party["size"]=json::array({current,maximum});out["party"]=party;}
 }
 if(auto b=in.find("buttons");b!=in.end()&&b->is_array()){
  json buttons=json::array();
  for(const auto&item:*b){
   if(buttons.size()==2)break;if(!item.is_object())continue;
   auto label=text(item,"label",32),url=text(item,"url",512);
   if(!label.empty()&&url.rfind("https://",0)==0){json button=json::object();button["label"]=label;button["url"]=url;buttons.push_back(button);}
  }
  if(!buttons.empty())out["buttons"]=buttons;
 }
 if(auto i=in.find("instance");i!=in.end()&&i->is_boolean())out["instance"]=i->get<bool>();
 return out;
}

// ---------- The connection to Discord ----------
struct Discord {
 Pipe pipe;std::string clientId,user,error;uint64_t nonce=0;
 void drop(){pipe.close();user.clear();}
 void lose(const std::string&why){drop();error=why;}
 bool connect(const std::string&id){
  drop();clientId=id;error="Discord is not running. Start the Discord desktop app.";
  for(const auto&base:pipeBases())for(int n=0;n<10;n++){
   if(!pipe.open(base+std::to_string(n)))continue;
   json hello=json::object();hello["v"]=1;hello["client_id"]=id;
   int32_t op=0;std::string body;
   if(sendFrame(pipe,Handshake,dump(hello))&&readFrame(pipe,op,body,5000)==1){
    json reply=json::parse(body,nullptr,false);
    if(op==Frame&&reply.is_object()&&str(reply,"evt")=="READY"){
     auto data=reply.find("data");
     if(data!=reply.end()&&data->is_object()){auto who=data->find("user");if(who!=data->end()&&who->is_object()){user=text(*who,"global_name",64);if(user.empty())user=text(*who,"username",64);}}
     error.clear();return true;
    }
    error=op==Close&&reply.is_object()?"Discord refused the connection: "+clip(str(reply,"message"),200):"Discord sent an unexpected reply.";
   }else error="Discord did not answer.";
   pipe.close();
  }
  return false;
 }
 // Pings and closes that Discord sends on its own. False when the connection is gone.
 bool other(int32_t op,const std::string&body){
  if(op==Ping)return sendFrame(pipe,Pong,body)||(lose("Discord was closed."),false);
  if(op==Close){json reply=json::parse(body,nullptr,false);lose(reply.is_object()&&!str(reply,"message").empty()?"Discord closed the connection: "+clip(str(reply,"message"),200):"Discord was closed.");return false;}
  return true;
 }
 bool pump(){
  while(pipe.isOpen()){
   long waiting=pipe.waiting();if(waiting<0){lose("Discord was closed.");return false;}if(waiting==0)return true;
   int32_t op=0;std::string body;if(readFrame(pipe,op,body,2000)!=1){lose("Discord was closed.");return false;}
   if(!other(op,body))return false;
  }
  return false;
 }
 // An object shows a status; null clears it. True when Discord confirmed it.
 bool setActivity(const json&activity){
  const std::string id=std::to_string(++nonce);
  json args=json::object();
#ifdef _WIN32
  args["pid"]=int64_t(GetCurrentProcessId());
#else
  args["pid"]=int64_t(getpid());
#endif
  args["activity"]=activity;
  json command=json::object();command["cmd"]="SET_ACTIVITY";command["args"]=args;command["nonce"]=id;
  if(!sendFrame(pipe,Frame,dump(command))){lose("Discord was closed.");return false;}
  const auto until=Clock::now()+std::chrono::seconds(5);
  for(;;){
   auto left=std::chrono::duration_cast<std::chrono::milliseconds>(until-Clock::now()).count();
   int32_t op=0;std::string body;int r=left>0?readFrame(pipe,op,body,int(left)):0;
   if(r==0){lose("Discord did not confirm the status.");return false;}
   if(r<0){lose("Discord was closed.");return false;}
   if(op!=Frame){if(!other(op,body))return false;continue;}
   json reply=json::parse(body,nullptr,false);if(!reply.is_object()||str(reply,"nonce")!=id)continue;
   if(str(reply,"evt")=="ERROR"){auto data=reply.find("data");error="Discord rejected the status: "+(data!=reply.end()&&data->is_object()?clip(str(*data,"message"),300):std::string("unknown reason"));return false;}
   error.clear();return true;
  }
 }
};

// ---------- The browser side (native messaging) ----------
static bool readMessage(std::string&out){
 uint32_t size=0;if(std::fread(&size,1,4,stdin)!=4)return false;
 if(!size||size>MAX_BROWSER_MESSAGE)return false;
 out.assign(size,'\0');return std::fread(&out[0],1,size,stdin)==size;
}
static void writeMessage(const json&message){
 const std::string body=dump(message);uint32_t size=uint32_t(body.size());
 std::fwrite(&size,1,4,stdout);std::fwrite(body.data(),1,body.size(),stdout);std::fflush(stdout);
}
static json status(const Discord&discord,bool showing){
 json s=json::object();s["type"]="status";s["discord"]=discord.pipe.isOpen()?"connected":"unavailable";s["showing"]=showing&&discord.pipe.isOpen();
 if(discord.pipe.isOpen()&&!discord.user.empty())s["user"]=discord.user;
 if(!discord.error.empty())s["error"]=discord.error;
 return s;
}
static bool apply(Discord&discord,const std::string&id,const json&activity){
 if(activity.is_null()){if(discord.pipe.isOpen()){discord.setActivity(activity);discord.drop();}discord.error.clear();return false;}
 bool fresh=false;
 if(!discord.pipe.isOpen()||discord.clientId!=id){if(!discord.connect(id))return false;fresh=true;}
 if(discord.setActivity(activity))return true;
 // The connection had gone stale (Discord was restarted since the last status): connect again, once.
 if(!fresh&&!discord.pipe.isOpen()&&discord.connect(id))return discord.setActivity(activity);
 return false;
}

int main(){
#ifdef _WIN32
 _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#else
 std::signal(SIGPIPE,SIG_IGN);
#endif
 Discord discord;std::string id,message;json activity=nullptr;bool showing=false;
 while(readMessage(message)){
  try{
   json m=json::parse(message,nullptr,false);
   const std::string type=m.is_object()?str(m,"type"):std::string();
   if(type=="activity"){
    const std::string wanted=str(m,"clientId");
    if(!validId(wanted)){json s=json::object();s["type"]="status";s["discord"]="unavailable";s["showing"]=false;s["error"]="The Discord application ID is not valid.";writeMessage(s);continue;}
    auto given=m.find("activity");id=wanted;activity=given!=m.end()&&given->is_object()?clean(*given):json(nullptr);
    showing=apply(discord,id,activity);
   }else if(type=="ping"){
    // The extension checks in every few seconds: notice Discord closing, and show the status again once it is back.
    if(discord.pipe.isOpen())discord.pump();
    if(!discord.pipe.isOpen())showing=activity.is_null()?false:apply(discord,id,activity);
   }else continue;
   writeMessage(status(discord,showing));
  }catch(...){
   discord.lose("The helper could not process that request.");showing=false;writeMessage(status(discord,false));
  }
 }
 discord.drop();
 return 0;
}
