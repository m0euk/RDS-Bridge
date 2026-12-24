#!/usr/bin/env node
/* apinames_test.js -- every message Bridge sends to SDRConnect uses a name SDRplay has published.
 *
 *   node test/apinames_test.js [build.html]     (default ../index.html)
 *
 * WHY THIS EXISTS (0.12.2). From before 0.8.0 until 0.12.1, Bridge sent {event_type:"rds_stream_enable"}
 * on every connect. That name has never appeared in SDRplay's published WebSocket API (not 1.0.3, not
 * 1.0.4). SDRConnect up to 1.0.10 ignored it, so it "worked" for a year and was left in on that basis.
 * SDRConnect 1.0.12 (API 1.0.4) closes the socket on it -- code 1000, reason "Error" -- the instant it
 * arrives. Confirmed by a user console test on 22-Dec-2026: api_version answered "1.0.4", property pushes
 * flowed normally, and the connection closed the moment rds_stream_enable was sent. Every 0.12.1 user on
 * 1.0.11+ saw "connected." followed at once by "connection closed", and could do nothing about it.
 *
 * The rule this suite enforces: Bridge sends ONLY event types and property names from the published API,
 * and never writes a property the API marks read-only. "It works because the other end ignores it" is
 * not support.
 *
 * Three groups:
 *   1  STATIC  -- every name written as a literal at a send site, plus the arrays fed to getProp, read out
 *                 of the build and checked against the published list.
 *   2  AUDIT   -- every send site whose name is computed at runtime must be one of the sites audited here.
 *                 A new computed site fails the suite until someone looks at it and adds it, so the static
 *                 group cannot be walked round by building a name in a variable.
 *   3  DRIVEN  -- the real shell in jsdom against a mock SDRConnect that behaves exactly as 1.0.12 was
 *                 measured to: answers published names, and closes 1000 "Error" on anything else. Connect,
 *                 open, select a device and start streaming; the link must still be up at the end.
 *
 * The published list below is transcribed from SDRplay's SDRconnect WebSocket API document, version 1.0.4
 * (https://www.sdrplay.com/docs/SDRconnect_WebSocket_API.pdf). Add a name here ONLY after reading it in
 * that document. Never add a name because Bridge sends it and the radio seemed not to mind -- that is
 * precisely the reasoning that kept rds_stream_enable alive.
 */

const fs = require("fs");
const path = require("path");

const BUILD = process.argv[2] || path.join(__dirname, "..", "index.html");
const src = fs.readFileSync(BUILD, "utf8");

/* ---------- the published API (1.0.4) ------------------------------------------------- */

const EVENT_TYPES = new Set([
  "set_property", "get_property",
  "iq_stream_enable", "audio_stream_enable", "spectrum_enable", "device_stream_enable",
  "selected_device", "selected_device_serial", "selected_device_name",
  "start_recording", "stop_recording", "apply_device_profile",
  "set_primary_device_enable", "set_secondary_device_enable",
  "auth",
]);
const RO = new Set([
  "lna_state_min", "lna_state_max", "demod_max_bandwidth", "started", "overload", "can_control",
  "wfm_stereo", "rds_ps", "rds_pi", "rds_pty", "rds_radiotext", "signal_power", "signal_snr",
  "valid_antennas", "valid_devices", "active_device", "api_version", "iq_available",
]);
const RW = new Set([
  "device_center_frequency", "device_sample_rate", "device_vfo_frequency", "lna_state",
  "filter_bandwidth", "demodulator",
  "audio_volume_percent", "audio_mute", "audio_limiters", "audio_filter",
  "squelch_enable", "squelch_threshold", "agc_enable", "agc_threshold", "wfm_stereo_enable",
  "noise_reduction_enable", "noise_reduction_strength", "nfm_deemphasis_enable",
  "spectrum_ref_level", "spectrum_base", "rds_enable",
  "am_lowcut_frequency", "ssb_lowcut_frequency", "nfm_lowcut_frequency", "active_antenna",
]);
const PROPS = new Set([...RO, ...RW]);

/* ---------- assertions ---------------------------------------------------------------- */

let pass = 0;
const fails = [];
function ok(label, cond, detail) {
  if (cond) pass++;
  else fails.push(label + (detail ? "\n      " + detail : ""));
}

/* Comments are stripped before reading names: a comment that MENTIONS rds_stream_enable (0.12.2's does,
   on purpose, so the reason is next to the fix) must not count as Bridge sending it. Strings survive. */
function stripComments(s) {
  let out = "", i = 0, q = null;
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (q) { out += c; if (c === "\\") { out += n; i += 2; continue; } if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
    if (c === "/" && n === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; continue; }
    if (c === "/" && n === "/" && s[i - 1] !== ":" && s[i - 1] !== "\\") { const e = s.indexOf("\n", i); i = e < 0 ? s.length : e; continue; }
    out += c; i++;
  }
  return out;
}
/* The shell only: the decode workers never talk to SDRConnect, and their source is not code here. */
const scripts = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
const shell = stripComments(scripts.replace(/String\.raw`[\s\S]*?`/g, "``"));

/* ---------- GROUP 1: static names ----------------------------------------------------- */

const lit = (re) => [...shell.matchAll(re)].map((m) => m[1]);
const enables = lit(/\benable\(\s*"([^"]+)"/g);
const evLits = lit(/event_type\s*:\s*"([^"]+)"/g);
const sets = lit(/\bsetProp\(\s*"([^"]+)"/g);
const gets = lit(/\bgetProp\(\s*"([^"]+)"/g);
const getArrays = [...shell.matchAll(/\[((?:\s*"[^"]+"\s*,?)+)\]\s*\.forEach\(\s*getProp\s*\)/g)]
  .flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
const antMatch = shell.match(/ANTCFG_PROPS\s*=\s*\[([^\]]*)\]/);
const antProps = antMatch ? [...antMatch[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];

ok("1.0 found the send sites at all (enable/setProp/getProp literals)",
  enables.length >= 3 && sets.length >= 3 && gets.length >= 5,
  `enable ${enables.length}, setProp ${sets.length}, getProp ${gets.length} -- extraction is broken, not the build`);
ok("1.0b found ANTCFG_PROPS", antProps.length > 0);

for (const e of new Set(enables)) ok(`1.1 enable("${e}") is a published event type`, EVENT_TYPES.has(e),
  `"${e}" is not in the SDRconnect WebSocket API 1.0.4. SDRConnect 1.0.12 closes the connection on it.`);
for (const e of new Set(evLits)) ok(`1.2 event_type "${e}" is published`, EVENT_TYPES.has(e));
for (const p of new Set(sets)) {
  ok(`1.3 setProp("${p}") names a published property`, PROPS.has(p));
  ok(`1.4 setProp("${p}") is not read-only`, !RO.has(p));
}
for (const p of new Set([...gets, ...getArrays])) ok(`1.5 getProp("${p}") names a published property`, PROPS.has(p));
for (const p of antProps) {
  ok(`1.6 ANTCFG_PROPS "${p}" is published (it is both read and WRITTEN)`, PROPS.has(p));
  ok(`1.7 ANTCFG_PROPS "${p}" is writable`, !RO.has(p));
}
/* The in-app CHANGELOG names it on purpose, to explain the fix to users -- that is text, not a message. */
const shellNoChangelog = shell.replace(/var CHANGELOG\s*=\s*\[[\s\S]*?\n\];/, "");
ok("1.8a CHANGELOG block located (so 1.8 is not vacuous)", shellNoChangelog.length < shell.length);
ok("1.8 rds_stream_enable appears nowhere in the shell's code (in-app CHANGELOG text excepted)", !/rds_stream_enable/.test(shellNoChangelog));

/* ---------- GROUP 2: computed names --------------------------------------------------- */
/* Any call whose first argument is not a string literal. Each one audited here, by its argument text.
   enable(e,...) / send(o) inside the helpers' own definitions are the helpers, not callers. */
const AUDITED = {
  "getProp(p":           "antCfgCapture: p iterates ANTCFG_PROPS (checked in 1.6)",
  "setProp(w.property":  "antCfgApply: w comes from antCfgPlan, which emits only ANTCFG_PROPS keys (checked in 1.6/1.7)",
  "getProp(w.property":  "antCfgApply readback: same plan as above",
};
const computed = [...shell.matchAll(/\b(setProp|getProp|enable)\(\s*([^"\s)][^,)]*)/g)]
  .map((m) => m[1] + "(" + m[2].trim())
  .filter((s) => !/^enable\(e$/.test(s));
for (const c of computed) ok(`2.1 computed send site "${c}" has been audited`, c in AUDITED,
  "a message name is built at runtime here; check every value it can take against the published list, then add it to AUDITED");
const plan = (shell.match(/function antCfgPlan\([\s\S]*?\n\}/) || [""])[0];
ok("2.2 antCfgPlan builds its writes from ANTCFG_PROPS only", /ANTCFG_PROPS\.forEach/.test(plan) && !/property\s*:\s*"/.test(plan));
const sendCalls = [...shell.matchAll(/\bsend\(\s*\{[^}]*\}/g)].map((m) => m[0]);
for (const s of sendCalls) ok(`2.3 raw send() names its event_type as a published literal or the helper's e: ${s.slice(0, 60)}`,
  /event_type\s*:\s*"[^"]+"/.test(s) || /event_type\s*:\s*e\b/.test(s));
const rawWs = [...shell.matchAll(/\bws\.send\(/g)].length;
ok("2.4 ws.send is called from send() only", rawWs === 1, `${rawWs} ws.send( sites -- a new one bypasses every check above`);

/* ---------- GROUP 3: driven against a 1.0.12-shaped server ---------------------------- */

let JSDOM;
try { ({ JSDOM } = require("jsdom")); } catch (_) { JSDOM = null; }

function driven() {
  return new Promise((resolve) => {
    const sent = [], bad = [];
    let sock = null, closedBy = null;
    const dom = new JSDOM(src, {
      runScripts: "dangerously", pretendToBeVisual: true,
      beforeParse(w) {
        w.WebSocket = function (url) {
          sock = this; this.url = url; this.readyState = 0; this.binaryType = "blob";
          this.send = (m) => {
            if (this.readyState !== 1) return;
            let o; try { o = JSON.parse(m); } catch (_) { o = {}; }
            sent.push(o);
            const okEv = EVENT_TYPES.has(o.event_type);
            const isProp = o.event_type === "set_property" || o.event_type === "get_property";
            const okProp = !isProp || PROPS.has(o.property);
            const okWrite = o.event_type !== "set_property" || !RO.has(o.property);
            if (!(okEv && okProp && okWrite)) {
              bad.push(o);
              /* what 1.0.12 was measured to do: close straight away, code 1000, reason "Error" */
              this.readyState = 3; closedBy = o;
              setTimeout(() => this.onclose && this.onclose({ code: 1000, reason: "Error" }), 0);
            }
          };
          this.close = () => { this.readyState = 3; };
        };
        w.WebSocket.OPEN = 1;
        w.Worker = function () { this.postMessage = () => {}; this.terminate = () => {}; };
        w.URL.createObjectURL = () => "blob:x";
        w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => ({ data: [] }) });
        w.alert = () => {}; w.confirm = () => false;
      },
    });
    const w = dom.window;
    const push = (property, value) => sock && sock.readyState === 1 && sock.onmessage &&
      sock.onmessage({ data: JSON.stringify({ event_type: "property_changed", property, value: String(value), device: "primary" }) });
    setTimeout(() => {
      try {
        if (typeof w.connect !== "function") { resolve({ err: "connect() not found" }); return; }
        w.connect();
        sock.readyState = 1; sock.onopen && sock.onopen();
        /* what SDRConnect pushes on connect -- so the code paths that react to device state run too */
        push("valid_devices", "RSPdxR2 (Full IQ)"); push("active_device", "RSPdxR2 (Full IQ)");
        push("can_control", "true"); push("device_sample_rate", 2000000);
        push("device_center_frequency", 98000000); push("device_vfo_frequency", 98000000);
        push("valid_antennas", "Antenna A,Antenna B,Antenna C"); push("active_antenna", "Antenna A");
        push("api_version", "1.0.4");
      } catch (e) { resolve({ err: "threw during connect: " + e.message }); return; }
      setTimeout(() => {
        try { if (sock.readyState === 1 && typeof w.startIQ === "function") w.startIQ(); } catch (_) {}
        setTimeout(() => {
          const log = (() => { try { return w.eval("logAll").join("\n"); } catch (_) { return ""; } })();
          resolve({ sent, bad, closedBy, open: sock.readyState === 1, log });
        }, 2500);
      }, 300);
    }, 1200);
  });
}

(async () => {
  if (!JSDOM) {
    ok("3.0 jsdom is installed (cd test && npm install)", false);
  } else {
    const r = await driven();
    if (r.err) ok("3.0 shell could be driven", false, r.err);
    else {
      ok("3.1 Bridge sent messages at all (connect path ran)", r.sent.length >= 10, `${r.sent.length} sent`);
      ok("3.2 connect sends rds_enable (the published RDS switch still reaches the radio)",
        r.sent.some((o) => o.event_type === "set_property" && o.property === "rds_enable" && o.value === "true"));
      ok("3.3 every message sent on connect + start was published",
        r.bad.length === 0, r.bad.map((o) => JSON.stringify(o)).join("\n      "));
      ok("3.4 a 1.0.12-shaped SDRConnect is still connected at the end", r.open,
        r.closedBy ? "server closed on " + JSON.stringify(r.closedBy) : "socket not open");
      ok("3.5 streaming was asked for (iq_stream_enable true reached the server)",
        r.sent.some((o) => o.event_type === "iq_stream_enable" && o.value === "true"));
      ok("3.6 the log does not report the link closing", !/connection closed/.test(r.log));
    }
  }

  if (fails.length) {
    fails.forEach((f) => console.log("FAIL  " + f));
    console.log(`\n${pass} passed, ${fails.length} failed`);
    process.exit(1);
  }
  console.log(`${pass} passed, 0 failed`);
  process.exit(0);
})().catch((e) => { console.error("FAIL  apinames_test threw -- Error: " + (e && e.stack || e)); process.exit(1); });
