Project archived on 2026-03-05. I'm no longer interested in Twitch. So much garbage content. Every time I go on the site it's worse.

# TwitchAdSolutions

This repo aims to provide multiple solutions for blocking Twitch ads.

**Don't combine Twitch specific ad blockers.**

## Recommendations

Proxies are the most reliable way of avoiding ads ([buffering / downtime info](full-list.md#proxy-issues)).

- `TTV LOL PRO` - [chrome](https://chrome.google.com/webstore/detail/ttv-lol-pro/bpaoeijjlplfjbagceilcgbkcdjbomjd) / [firefox](https://addons.mozilla.org/addon/ttv-lol-pro/) / [code](https://github.com/younesaassila/ttv-lol-pro)

Alternatively:

- `Twitch Turbo` - https://www.twitch.tv/turbo
- `Alternate Player for Twitch.tv` - [chrome](https://chrome.google.com/webstore/detail/alternate-player-for-twit/bhplkbgoehhhddaoolmakpocnenplmhf) / [firefox](https://addons.mozilla.org/en-US/firefox/addon/twitch_5/)
- `Purple AdBlock` - [chrome](https://chrome.google.com/webstore/detail/purple-adblock/lkgcfobnmghhbhgekffaadadhmeoindg) / [firefox](https://addons.mozilla.org/en-US/firefox/addon/purpleadblock/) / [userscript](https://raw.githubusercontent.com/arthurbolsoni/Purple-adblock/refs/heads/main/platform/tampermonkey/dist/purpleadblocker.user.js) / [code](https://github.com/arthurbolsoni/Purple-adblock/)
- `AdGuard Extra` - [chrome](https://chrome.google.com/webstore/detail/adguard-extra-beta/mglpocjcjbekdckiahfhagndealpkpbj) / [firefox](https://github.com/AdguardTeam/AdGuardExtra/#firefox) / [userscript](https://userscripts.adtidy.org/release/adguard-extra/1.0/adguard-extra.user.js)
- `vaft` - see below
- `TTV Ad Mute` - [firefox](https://addons.mozilla.org/en-US/firefox/addon/twitch-tv-ad-mute/) / [code](https://github.com/drj101687/ttv-ad-mute)

[Read this for a full list and descriptions.](full-list.md)

[Also see this list maintained by @zGato.](https://github.com/zGato/ScrewTwitchAds)

## Scripts

**There are better / easier to use methods in the above recommendations.**

- vaft - [userscript](https://github.com/JohnFawkes/TwitchAdSolutions/raw/master/vaft/vaft.user.js) / [ublock](https://raw.githubusercontent.com/JohnFawkes/TwitchAdSolutions/master/vaft/vaft-ublock-origin.js) / [ublock (permalink)](https://raw.githubusercontent.com/JohnFawkes/TwitchAdSolutions/89093822979f851531e5dda4e29e2c05f7a7be63/vaft/vaft-ublock-origin.js)
  - Attempts to get a clean stream as fast as it can
  - If it fails to get a clean stream it removes ad segments (no playback until ad-free stream is found)
- video-swap-new - [userscript](https://github.com/JohnFawkes/TwitchAdSolutions/raw/master/video-swap-new/video-swap-new.user.js) / [ublock](https://raw.githubusercontent.com/JohnFawkes/TwitchAdSolutions/master/video-swap-new/video-swap-new-ublock-origin.js) / [ublock (permalink)](https://raw.githubusercontent.com/JohnFawkes/TwitchAdSolutions/89093822979f851531e5dda4e29e2c05f7a7be63/video-swap-new/video-swap-new-ublock-origin.js)
  - Attempts to get a clean stream
  - If it fails to get a clean stream it removes ad segments (no playback until ad-free stream is found)
  - Not recommended, `vaft` is a better script

### Kick

- kick - [userscript](https://github.com/JohnFawkes/TwitchAdSolutions/raw/master/kick/kick.user.js)
  - For `kick.com`, not Twitch. Opts the playback session out of ads outright, so there's nothing to detect, strip or wait out
  - Userscript only - it hooks `fetch` on the page, so there's no uBlock Origin version

Kick streams through Amazon IVS, which inserts its ads server side: they arrive in the same HLS playlist as the stream, so there's no ad request to block. IVS does take the decision from a claim in the playback token though, [`aws:ads-opt-out`](https://docs.aws.amazon.com/ivs/latest/LowLatencyUserGuide/server-side-ad-insertion.html), and Kick's public channel endpoint hands out a playback url that already carries it while the player's own playback request doesn't. The script spots an ad-serving playback url in a response and swaps in the opted-out one before the player starts.

That claim is read once, when playback initialises, and not again for the rest of the session, which is why this needs none of what the Twitch scripts do - no ad detection, no backup stream, no segment stripping, no touching the player. It also means the swap has to land before playback starts, so the script runs at `document-start`.

The IVS player SDK doesn't use the swapped url as given. It takes the token off it and rebuilds the request around it, appending its own parameters (`player_version`, `browser_family`, `supported_codecs` and so on) and putting `token` last:

```
.../channel.<id>.m3u8?browser_family=firefox&...&player_version=1.56.2&...&token=<the swapped token>
```

So what has to be right is the **token** on the url the script substitutes. Nothing else about that url is guaranteed to survive, and a change that moved the opt-out anywhere other than the token would silently stop working.

You'll see `kick: opted the playback session out of ads` in the console, once each time the player asks for the master playlist - more than once per stream, since those tokens expire after a few minutes and each re-request goes through the hook again. Repeats reuse the cached url, so they cost no extra channel lookup. It leaves the stream alone and says why if the channel lookup fails or comes back without the claim.

To check it reached the player rather than just firing, run this on a stream and look for `ads-opt-out: true`:

```js
performance.getEntriesByType('resource').map(e => e.name)
  .filter(n => n.includes('playback.live-video.net'))
  .forEach((n, i) => {
    const m = /[?&]token=([^&]+)/.exec(n);
    if (!m) { console.log(i, 'no token', n.slice(0, 60)); return; }
    let p = decodeURIComponent(m[1]).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    p += '='.repeat((4 - p.length % 4) % 4);
    console.log(i, 'ads-opt-out:', JSON.parse(atob(p))['aws:ads-opt-out'] === true);
  });
```

## Applying a script (uBlock Origin)

- Navigate to the uBlock Origin Dashboard (the extension options)
- Under the `My filters` tab add `twitch.tv##+js(twitch-videoad)`.
- Under the `Settings` tab, enable `I am an advanced user`, then click the cog that appears. Modify the value of `userResourcesLocation` from `unset` to the full url of the solution you wish to use (if a url is already in use, add a space after the existing url). e.g. `userResourcesLocation https://raw.githubusercontent.com/JohnFawkes/TwitchAdSolutions/master/vaft/vaft-ublock-origin.js` 
- To ensure uBlock Origin loads the script I recommend that you disable/enable the uBlock Origin extension (or restart your browser).

To stop using a script remove the filter and make the url `unset`.

*For the sake of security it's recommended to use a permalink when using uBlock Origin (permalinks do not auto update).*

*The scripts __may randomly stop being applied by uBlock Origin__ for unknown reasons ([#200](https://github.com/pixeltris/TwitchAdSolutions/issues/200)). It's recommended to use the userscript versions instead.*

## Applying a script (userscript)

Viewing one of the userscript files should prompt the given script to be added when you have a userscript manager installed.

Userscript managers:

- https://violentmonkey.github.io/
- https://www.tampermonkey.net/
- https://apps.apple.com/us/app/userscripts/id1463298887

*Greasemonkey doesn't work with the scripts.*

The scripts have to run in the page's own JavaScript context. They replace `window.Worker` and `window.fetch` so that Twitch's own code picks up the replacements, which can't happen if the userscript manager runs the script in an isolated context. This is what the `@inject-into page` line in the userscript header asks for, and why not every manager works.

[AdGuard](https://adguard.com/kb/general/userscripts/) can also host userscripts (on Windows, Mac and Android). It isn't known whether these scripts work there: AdGuard doesn't list `@inject-into` among the userscript properties it supports, so whether it gives the script the page's context or an isolated one hasn't been established. If you try it, you can check for yourself in the browser console on a stream:

```js
window.twitchAdSolutionsVersion              // the script loaded (a number, not undefined)
Worker.toString().includes('twitchBlobUrl')  // the hook actually landed (true)
```

The second line is the one that matters. The script can load and log its startup line while its hooks sit on an isolated context, doing nothing.

## Issues with the scripts

If the script doesn't work or you're experiencing freezing / buffering issues see [issues.md](issues.md)
