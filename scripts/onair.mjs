// `pnpm onair`: the voice, the game and the app in one command, then the page in
// its own Chrome window. Quitting that Chrome (Cmd-Q; on macOS closing the
// window leaves it running) or pressing Ctrl-C stops all of it.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import readline from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_URL = "http://127.0.0.1:3002";
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// A first `pnpm tts` installs its Python environment before it listens (the
// model itself downloads later, on the first line it speaks).
const READY_TIMEOUT_MS = 15 * 60_000;
// How long a stopped server gets to exit before it is killed: the TTS server
// waits for a generation or a model download in flight.
const STOP_GRACE_MS = 5_000;

const children = [];
let stopping = false;

// `onExit` says what its exit means; by default it is a failure.
function run(name, command, args, { quiet = false, onExit } = {}) {
  // Its own process group, so stopping it also stops what pnpm started.
  const child = spawn(command, args, {
    cwd: root,
    detached: true,
    stdio: ["ignore", quiet ? "ignore" : "pipe", quiet ? "ignore" : "pipe"],
  });
  for (const [input, output] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ]) {
    if (!input) continue;
    readline.createInterface({ input }).on("line", (line) => {
      if (line.trim() !== "") output.write(`[${name}] ${line}\n`);
    });
  }
  child.on("error", (error) => {
    console.error(`[onair] ${name} failed to start: ${error.message}`);
    stop(1);
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    if (onExit) {
      onExit();
      return;
    }
    console.error(`[onair] ${name} exited (${signal ?? code}); stopping.`);
    stop(1);
  });
  child.name = name;
  children.push(child);
  return child;
}

// Signals a child's whole group (what pnpm started may outlive pnpm itself);
// false once nothing in the group is left.
function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
    return true;
  } catch (error) {
    if (error.code !== "ESRCH") console.error(`[onair] ${error.message}`);
    return false;
  }
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  // A closed terminal fails every write with EIO; uncaught, that would end the
  // launcher before the SIGKILL below. There is nowhere left to report to.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", () => {});
  }
  for (const child of children) signalGroup(child, "SIGTERM");
  const deadline = Date.now() + STOP_GRACE_MS;
  let alive = children;
  while (alive.length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    alive = alive.filter((child) => signalGroup(child, 0));
  }
  for (const child of alive) {
    console.error(`[onair] killing what is left of the ${child.name} server`);
    signalGroup(child, "SIGKILL");
  }
  process.exit(code);
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function pageAnswers() {
  try {
    // The first request also waits for the dev server's first compile.
    return (await fetch(APP_URL)).ok;
  } catch {
    return false;
  }
}

async function waitFor(name, check) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (!stopping) {
    if (await check()) {
      console.log(`[onair] ${name} ready`);
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `${name} was not ready after ${READY_TIMEOUT_MS / 60_000} min`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

// SIGHUP: the terminal closed. The servers are in groups of their own, so
// without this they would outlive the launcher and keep the ports.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => stop(0));
}

for (const [port, name] of [
  [8000, "tts"],
  [3003, "game"],
  [3002, "dev"],
]) {
  if (await portOpen(port)) {
    console.error(
      `[onair] port ${port} is already in use; stop the running \`pnpm ${name}\` first.`,
    );
    process.exit(1);
  }
}

// The voice starts first: the page asks it for a line as it loads.
run("tts", "pnpm", ["run", "--silent", "tts"]);
run("game", "pnpm", ["run", "--silent", "game"]);
run("dev", "pnpm", ["run", "--silent", "dev"]);

try {
  await waitFor("tts", () => portOpen(8000));
  await waitFor("game", () => portOpen(3003));
  await waitFor("dev", pageAnswers);
} catch (error) {
  console.error(`[onair] ${error.message}`);
  stop(1);
}

if (!stopping) {
  if (existsSync(CHROME)) {
    // A profile of its own makes this a separate Chrome, whatever other Chrome
    // windows are open, so quitting it stops the show and nothing else.
    run(
      "chrome",
      CHROME,
      [
        `--app=${APP_URL}`,
        `--user-data-dir=${path.join(root, ".onair", "chrome")}`,
        "--no-first-run",
        "--no-default-browser-check",
      ],
      {
        // Chrome logs plenty of noise of its own.
        quiet: true,
        onExit: () => {
          console.log("[onair] Chrome quit; stopping.");
          stop(0);
        },
      },
    );
    console.log(
      "[onair] on stage. Quit its Chrome (Cmd-Q) or press Ctrl-C to stop.",
    );
  } else {
    console.log(`[onair] open ${APP_URL}. Press Ctrl-C to stop.`);
  }
}
