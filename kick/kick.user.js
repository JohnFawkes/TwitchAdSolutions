// ==UserScript==
// @name         TwitchAdSolutions (kick)
// @namespace    https://github.com/JohnFawkes/TwitchAdSolutions
// @version      1.0.0
// @description  Blocks Kick video ads by opting the playback session out of them
// @updateURL    https://github.com/JohnFawkes/TwitchAdSolutions/raw/master/kick/kick.user.js
// @downloadURL  https://github.com/JohnFawkes/TwitchAdSolutions/raw/master/kick/kick.user.js
// @author       https://github.com/JohnFawkes/TwitchAdSolutions
// @match        *://*.kick.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// ==/UserScript==
(function() {
    'use strict';
    // Kick streams through Amazon IVS. IVS serves its ads server side, so there's no ad request to
    // block and no separate ad playlist - but IVS takes the decision from a claim in the playback
    // token: 'aws:ads-opt-out'. It's read once, when playback initialises, and not again for the
    // rest of the session, so all this has to do is make sure the token the player starts with
    // carries it. No ad detection, no segment stripping, no touching the player.
    // https://docs.aws.amazon.com/ivs/latest/LowLatencyUserGuide/server-side-ad-insertion.html
    const ourKickAdSolutionsVersion = 1;
    if (typeof window.kickAdSolutionsVersion !== 'undefined' && window.kickAdSolutionsVersion >= ourKickAdSolutionsVersion) {
        console.log('skipping kick as there\'s another script active. ourVersion:' + ourKickAdSolutionsVersion + ' activeVersion:' + window.kickAdSolutionsVersion);
        window.kickAdSolutionsVersion = ourKickAdSolutionsVersion;
        return;
    }
    window.kickAdSolutionsVersion = ourKickAdSolutionsVersion;

    const OptOutClaim = 'aws:ads-opt-out';
    const IvsPlaybackHost = 'playback.live-video.net';
    // Kick's public channel endpoint hands out a playback url whose token already carries the
    // opt-out claim. The player's own playback request doesn't, which is where the ads come from.
    const ChannelApi = 'https://kick.com/api/v2/channels/';
    // Paths that are pages rather than channels, so they're never looked up as one
    const NotChannelPaths = new Set([
        '', 'browse', 'categories', 'category', 'following', 'search', 'clips', 'about', 'help',
        'subscriptions', 'messages', 'settings', 'dashboard', 'login', 'signup', 'api', 'video',
        'videos', 'popout', 'moderator', 'legal', 'privacy', 'terms', 'transparency'
    ]);
    const CacheMinRemainingSeconds = 60;// Don't reuse a cached url that's about to expire

    const realFetch = window.fetch;
    const cleanUrlCache = new Map();// channel -> { url, expires }

    function decodeTokenClaims(token) {
        try {
            const payload = token.split('.')[1];
            if (!payload) {
                return null;
            }
            const padded = payload.replace(/-/g, '+').replace(/_/g, '/')
                + '='.repeat((4 - (payload.length % 4)) % 4);
            return JSON.parse(atob(padded));
        } catch {
            return null;
        }
    }
    function isOptedOut(playbackUrl) {
        const match = /[?&]token=([^&]+)/.exec(playbackUrl);
        if (!match) {
            return false;
        }
        const claims = decodeTokenClaims(decodeURIComponent(match[1]));
        return !!(claims && claims[OptOutClaim]);
    }
    function tokenExpiry(playbackUrl) {
        const match = /[?&]token=([^&]+)/.exec(playbackUrl);
        const claims = match ? decodeTokenClaims(decodeURIComponent(match[1])) : null;
        return claims && typeof claims.exp === 'number' ? claims.exp : 0;
    }
    function getChannelName() {
        const first = location.pathname.split('/').filter(Boolean)[0];
        if (!first) {
            return null;
        }
        const channel = decodeURIComponent(first).toLowerCase();
        return NotChannelPaths.has(channel) ? null : channel;
    }
    async function getOptedOutUrl(channel) {
        const cached = cleanUrlCache.get(channel);
        if (cached && cached.expires - CacheMinRemainingSeconds > Date.now() / 1000) {
            return cached.url;
        }
        cleanUrlCache.delete(channel);
        const response = await realFetch(ChannelApi + encodeURIComponent(channel), {
            headers: { 'Accept': 'application/json' },
            credentials: 'omit'// This endpoint is public, and the point is a token that isn't tied to the session
        });
        if (response.status !== 200) {
            console.log('kick: channel lookup for ' + channel + ' failed (' + response.status + ')');
            return null;
        }
        const url = (await response.json())?.playback_url;
        if (typeof url !== 'string' || !url.includes(IvsPlaybackHost)) {
            console.log('kick: no playback url for ' + channel);
            return null;
        }
        if (!isOptedOut(url)) {
            // Without the claim this url is no better than the one the player already has
            console.log('kick: the playback url for ' + channel + ' is not opted out of ads, leaving the stream alone');
            return null;
        }
        cleanUrlCache.set(channel, { url: url, expires: tokenExpiry(url) || (Date.now() / 1000 + 300) });
        return url;
    }
    // Rewrites whole IVS playback urls wherever they appear in a response body, so this doesn't
    // depend on which endpoint the player asked or how the json around them is shaped.
    const playbackUrlPattern = new RegExp('https?:\\\\?/\\\\?/[^"\\\\\\s]*' + IvsPlaybackHost.replace(/\./g, '\\.') + '[^"\\\\\\s]*', 'g');
    async function rewritePlaybackUrls(body) {
        const found = body.match(playbackUrlPattern);
        if (!found) {
            return null;
        }
        const needsOptOut = [...new Set(found)].filter((url) => !isOptedOut(url.replace(/\\\//g, '/')));
        if (needsOptOut.length === 0) {
            return null;
        }
        const channel = getChannelName();
        if (!channel) {
            return null;
        }
        const cleanUrl = await getOptedOutUrl(channel);
        if (!cleanUrl) {
            return null;
        }
        let rewritten = body;
        for (const url of needsOptOut) {
            // Match the escaping of whatever is being replaced, so escaped json stays valid
            const replacement = url.includes('\\/') ? cleanUrl.replace(/\//g, '\\/') : cleanUrl;
            rewritten = rewritten.split(url).join(replacement);
        }
        console.log('kick: opted the playback session out of ads (' + needsOptOut.length + ' url(s) replaced for ' + channel + ')');
        return rewritten;
    }
    function mayCarryPlaybackUrl(url, response) {
        if (typeof url !== 'string' || !/(^|\.)kick\.com$|^\/|^https?:\/\/[^/]*kick\.com/.test(url)) {
            return false;
        }
        if (!/playback|\/stream|\/channels?\//i.test(url)) {
            return false;
        }
        const type = response.headers.get('content-type') || '';
        return type.includes('json');
    }
    window.fetch = async function(input, init) {
        const response = await realFetch.apply(this, arguments);
        try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (!mayCarryPlaybackUrl(url, response)) {
                return response;
            }
            const body = await response.clone().text();
            const rewritten = await rewritePlaybackUrls(body);
            if (rewritten === null) {
                return response;
            }
            return new Response(rewritten, {
                status: response.status,
                statusText: response.statusText,
                headers: response.headers
            });
        } catch (err) {
            console.log('kick: failed to inspect a playback response: ' + err);
            return response;
        }
    };
    console.log('hookFetch (kick)');
})();
