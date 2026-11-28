# Contributing

Bug reports and pull requests are welcome.

## Reporting a problem

Please include:

- your browser and its version, and your Windows version
- what the extension's popup says (click its icon)
- what you expected Discord to show, and what it showed

Do not post your Discord token, sign-in details or anything from your browser's storage. The extension never needs them.

## Making changes

1. Keep the privacy rules: nothing that shows a player's class, team, health or whether they are alive, and no server addresses. Unlisted servers stay anonymous.
2. The page is not trusted. Anything new the page script reports must be checked in `cleanSnapshot` (`extension/presence.js`) and again in the helper's `clean` (`helper/host.cpp`).
3. Prefer reading stable things on the game page: element IDs and classes the game itself relies on, not text or layout.
4. Run the tests before sending a change:

   ```
   powershell -File helper/build.ps1
   node --test test/
   ```

   New behaviour needs a test. The tests must never talk to a real Discord app.
5. Keep comments short and plain: say why, not what.

## Licence

By sending a contribution you agree that it is released under the MIT licence in `LICENSE`.
