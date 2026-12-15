/**
 * Tries a page file again before the page is reloaded for it.
 *
 * A page is many small script files under /_next/static/, and a phone on a weak connection loses one
 * now and then. Next's own loader asks a second time 0.2-0.6 s later (its `retryAttempts >= 1`) and
 * then rejects with "Failed to load chunk <url> from module <id>", which recoverFromStaleDeployOnce()
 * answers by reloading the whole page. On a connection that is down for two seconds both requests are
 * lost, and whatever the person had typed goes with the reload.
 *
 * Measured on production, 12 Nov to 15 Dec 2026, each failure read against Railway's request log: of
 * 30 failures 23 were files the server had and never refused, 3 were files a release had just
 * replaced (404), and 4 were older than the log.
 *
 * How it works: a failed <script> raises `error`, and a capture listener on `window` hears it before
 * the loader's own handler does. The event is held there, the file is fetched again after 0.3, 1, 2
 * and 4 seconds, and a new <script> with the SAME src attribute runs it. The loader matches a file to
 * its waiting import by that attribute, so the import simply completes late.
 *
 * - The file is GONE (404 or 410): a retry cannot help, so the event goes straight back to the loader
 *   and the reload happens as it always did.
 * - The device says it is OFFLINE: the attempt waits for the connection to return (30 s at most),
 *   because a reload while offline replaces the page with the browser's own error page.
 * - Every attempt lost: the held event is raised again and the loader, then the reload, take over.
 *
 * This runs as an inline script BEFORE any bundle (app/layout.tsx): most of these failures happen in
 * the page's first seconds, before React could install anything. Plain ES5, try/catch around the
 * set-up, and a no-op where `fetch` or `Event` is missing, so its worst case is "the browser behaves
 * as it did before".
 */

import { inlineScriptLiteral } from "@/lib/security/inline-script-literal";

/** The wait before each attempt. Their number is the number of attempts. */
export const PAGE_FILE_RETRY_WAITS_MS = [300, 1_000, 2_000, 4_000];

/** The longest an attempt waits for an offline device to come back. */
export const PAGE_FILE_OFFLINE_WAIT_MS = 30_000;

/** An attempt that has not answered by now is given up, so a hung connection cannot hold the page. */
export const PAGE_FILE_ATTEMPT_TIMEOUT_MS = 15_000;

/** Set once the listener is in place, so a second copy of the script is a no-op. */
const INSTALLED_KEY = "__phxPageFileRetry";

export const PAGE_FILE_RETRY_BOOT_SCRIPT = `(function(){try{
var w=window,d=document,K=${inlineScriptLiteral(INSTALLED_KEY)},W=${inlineScriptLiteral(PAGE_FILE_RETRY_WAITS_MS)};
if(w[K]||typeof w.fetch!=="function"||typeof w.Event!=="function")return;w[K]=true;
var held={},over={};
function gone(s){return s===404||s===410;}
function lastStatus(url){try{var e=w.performance.getEntriesByName(url);return e.length?e[e.length-1].responseStatus||0:0;}catch(x){return 0;}}
function giveBack(src){var h=held[src];delete held[src];over[src]=true;for(var i=0;i<h.els.length;i++)h.els[i].dispatchEvent(new w.Event("error"));}
function run(src){var h=held[src],first=h.els[0],s=d.createElement("script");s.__phxRetry=true;s.async=true;
if(first.nonce)s.nonce=first.nonce;if(first.crossOrigin!==null&&first.crossOrigin!==undefined)s.crossOrigin=first.crossOrigin;
s.onload=function(){delete held[src];for(var i=0;i<h.els.length;i++)h.els[i].dispatchEvent(new w.Event("load"));};
s.setAttribute("src",src);d.head.appendChild(s);}
function ask(src){var c=typeof w.AbortController==="function"?new w.AbortController():null,
t=w.setTimeout(function(){if(c)c.abort();},${PAGE_FILE_ATTEMPT_TIMEOUT_MS});
w.fetch(src,{signal:c?c.signal:undefined}).then(function(r){if(gone(r.status))return "gone";if(!r.ok)return "lost";return r.text().then(function(){return "here";});}).then(null,function(){return "lost";}).then(function(a){
w.clearTimeout(t);if(a==="here")run(src);else if(a==="gone")giveBack(src);else again(src);});}
function again(src){var h=held[src];if(h.tries>=W.length){giveBack(src);return;}
var off=w.navigator&&w.navigator.onLine===false,done=false,t;
function go(){if(done)return;done=true;w.clearTimeout(t);w.removeEventListener("online",go);ask(src);}
t=w.setTimeout(go,off?${PAGE_FILE_OFFLINE_WAIT_MS}:W[h.tries]);h.tries++;w.addEventListener("online",go);}
w.addEventListener("error",function(e){var el=e.target;if(!el||el.tagName!=="SCRIPT")return;
var src=el.getAttribute("src");if(!src||src.indexOf("/_next/static/")<0||over[src])return;
if(el.__phxRetry){e.stopImmediatePropagation();if(el.parentNode)el.parentNode.removeChild(el);if(held[src])again(src);return;}
if(!held[src]&&gone(lastStatus(el.src))){over[src]=true;return;}
e.stopImmediatePropagation();if(held[src]){held[src].els.push(el);return;}
held[src]={els:[el],tries:0};again(src);},true);
}catch(e){}})();`;
