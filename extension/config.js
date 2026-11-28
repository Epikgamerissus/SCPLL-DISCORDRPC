// The one place to configure the extension.
export const CONFIG=Object.freeze({
 // Discord application ID: Discord Developer Portal -> your application -> General Information.
 // The application's NAME is what Discord shows after "Playing". A fork can leave it empty and
 // type its own ID into the extension's popup instead (handy while testing).
 clientId:'1576025499593871360',
 // The helper program's registered name (windows/net.scplegacylab.discord_status.json).
 hostName:'net.scplegacylab.discord_status',
 // The game website, used for the "Play" button. The pages the extension runs on are listed in
 // "content_scripts.matches" in manifest.json, and "sites" must list the same origins.
 site:'https://scplegacylab.net',
 sites:['https://scplegacylab.net','https://www.scplegacylab.net'],
 gameName:'SCP: Legacy Laboratory',
 // Pictures on the status: names of art assets uploaded to the Discord application
 // (Rich Presence -> Art Assets), or https image addresses.
 images:{logo:'logo_full',waiting:'hourglass'},
 buttonLabel:'Play in your browser',
 // Where players download the helper program (install.cmd). Shown in the popup when the helper is missing.
 helperDownload:'https://github.com/Epikgamerissus/SCPLL-DISCORDRPC/releases/latest'
});
