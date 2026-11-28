# Discord art assets

Upload these in the [Discord Developer Portal](https://discord.com/developers/applications): your application, **Rich Presence**, **Art Assets**, **Add Image(s)**. The asset name must be exactly the key below (Discord fills it in from the file name). New assets can take a few minutes to appear on profiles.

| Asset key | File | Size | Used for |
| --- | --- | --- | --- |
| `logo_full` | `logo_full.png` | 1024×1024 | large image, every stage |
| `hourglass` | `hourglass.png` | 1024×1024 | small image, while waiting for a match |

The keys are the ones the desktop game uses for the same moments. They are set in `extension/config.js` (`images`).

## Licences

- `logo_full.png` shows the SCP Foundation logo from the SCP Wiki, under CC BY-SA 3.0. Keep that licence for any edited copy.
- `hourglass.png` was drawn for this project and is under the MIT licence.

No art from *SCP: Secret Laboratory* is used. The desktop game also shows a picture per class; this extension does not show classes, so those are not needed.
