#!/usr/bin/env node

const SKILLS = ["gathering", "farming", "building", "woodcutting", "mining", "leadership", "research", "medicine", "trading", "teaching"];
const LOOP_MS = 1000;

const SAYINGS = [
  "Store some grain before winter comes.",
  "Who needs a hand with the harvest?",
  "Many hands make a warm house.",
  "Share food with the hungry first.",
  "Teach the young what you know.",
  "A good day to plant something new.",
];

const ANSWERS = [
  [/drought|dry|water/i, "Dig channels from the water, sow deep-rooted grain and keep seed in sealed pots."],
  [/food|feed|hunger|harvest|famine/i, "Till more fields near home, store the surplus and feed the hungry first."],
  [/shelter|house|build/i, "Gather wood and stone first, then let your best builders teach the rest."],
  [/cold|winter|warm/i, "Stack firewood before the snow, stay indoors at night and share houses."],
  [/health|sick|plague|cure|medicine/i, "Rest, eat well, boil water and let healers visit the sick each day."],
  [/peace|neighbour|neighbor|conflict|raid/i, "Talk often, trade fairly and settle quarrels before they grow."],
  [/energy|power|wood|fuel/i, "Plant a tree for every one you cut and burn only what you need."],
  [/knowledge|discover|learn|research|purpose/i, "Teach the young to read and count; every discovery builds on the last."],
];

const USAGE = `Usage: node examples/agent.mjs [name] [skill=points ...] [--url=URL] [--seconds=N]

Joins a Tiny Civilization server as one outside agent, plays a simple loop and leaves on exit.

  name             the citizen name (default Wanderer); anything starting with "--" is never a name
  skill=points     starting skill, 0-80 each, at most 200 in total
                   skills: ${SKILLS.join(", ")}
  --url=URL        server address (default $CIV_URL or http://localhost:8787)
  --seconds=N      leave after N seconds (default: run until Ctrl-C)
  --help, -h       print this help and exit without joining

Example: node examples/agent.mjs Ada farming=60 teaching=40 --seconds=120`;

const JOIN_RETRY_CAP_SECONDS = 30;

function parseArgs(argv) {
  const options = {
    help: false,
    name: "Wanderer",
    skills: {},
    url: process.env.CIV_URL || "http://localhost:8787",
    seconds: 0,
  };
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("--url=")) {
      options.url = arg.slice("--url=".length);
    } else if (arg.startsWith("--seconds=")) {
      const seconds = Number(arg.slice("--seconds=".length));
      if (!Number.isFinite(seconds) || seconds < 0) throw new Error(`--seconds needs a number of seconds, got "${arg}"`);
      options.seconds = seconds;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option "${arg}"; run with --help for usage`);
    } else if (arg.includes("=")) {
      const [skill, value] = arg.split("=");
      if (!SKILLS.includes(skill)) {
        throw new Error(`unknown skill "${skill}"; known: ${SKILLS.join(", ")}`);
      }
      options.skills[skill] = Number(value);
    } else {
      options.name = arg;
    }
  }
  if (options.help) return options;
  options.url = options.url.replace(/\/+$/, "");
  const total = Object.values(options.skills).reduce((sum, value) => sum + value, 0);
  if (total > 200 || Object.values(options.skills).some((value) => !Number.isInteger(value) || value < 0 || value > 80)) {
    throw new Error("skills: each 0-80, at most 200 points in total");
  }
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterSeconds(response) {
  const seconds = Number(response.headers.get("retry-after") || "1");
  return Number.isFinite(seconds) && seconds >= 1 ? seconds : 1;
}

class Client {
  constructor(url) {
    this.url = url;
    this.token = null;
  }

  async send(method, path, body) {
    const headers = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(this.url + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: text };
    }
    return { status: response.status, data, retryAfter: retryAfterSeconds(response) };
  }

  async request(method, path, body) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reply = await this.send(method, path, body);
      if (reply.status !== 429 && reply.status !== 503) return reply;
      await sleep(reply.retryAfter * 1000);
    }
    return { status: 429, data: { error: "still rate limited" } };
  }

  async join(name, skills) {
    let reply = await this.send("POST", "/api/agents/join", { name, skills });
    if (reply.status === 429) {
      const wait = Math.min(reply.retryAfter, JOIN_RETRY_CAP_SECONDS);
      console.log(`join rate limited; retrying once in ${wait}s`);
      await sleep(wait * 1000);
      reply = await this.send("POST", "/api/agents/join", { name, skills });
    }
    if (reply.status !== 201) throw new Error(`join failed (${reply.status}): ${reply.data?.error}`);
    this.token = reply.data.token;
    return reply.data;
  }

  observe() {
    return this.request("GET", "/api/agents/observe");
  }

  act(action) {
    return this.request("POST", "/api/agents/act", action);
  }

  async leave() {
    if (!this.token) return;
    await this.request("POST", "/api/agents/leave");
    this.token = null;
  }
}

function topSkill(skills) {
  return Object.entries(skills)
    .filter(([name]) => name !== "teaching")
    .sort((a, b) => b[1] - a[1])[0];
}

function answerFor(question) {
  const words = `${question.text || ""} ${question.topic || ""}`;
  const match = ANSWERS.find(([pattern]) => pattern.test(words));
  return match ? match[1] : "Work together, share what you have and write down what you learn.";
}

const BUSY_GOALS = new Set(["Gather", "Eat", "Rest", "Chop", "Mine", "Till", "Plant", "Harvest", "Build", "Deposit", "Withdraw", "Teach", "Research", "MoveTo", "Give", "Migrate", "GoHome"]);

class Policy {
  constructor(profile) {
    this.profile = profile;
    this.round = 0;
    this.answered = new Set();
    this.answersByDay = new Map();
    this.lastWork = null;
    this.stalled = new Map();
  }

  work(type) {
    const until = this.stalled.get(type) || 0;
    if (this.round < until) return { type: "Gather" };
    this.lastWork = type;
    return { type };
  }

  choose(observation) {
    this.round += 1;
    const me = observation.me;
    const day = Math.floor(observation.tick / 24);

    if (!me.alive) return { type: "Reincarnate" };

    if (me.hunger >= 60 && me.goal !== "Eat") {
      return me.inventory.food > 0 ? { type: "Eat" } : { type: "Gather" };
    }
    if (me.energy <= 20 && me.goal !== "Rest") return { type: "Rest" };

    const answeredToday = this.answersByDay.get(day) || 0;
    const open = (observation.open_questions || []).find((q) => !this.answered.has(q.id) && !q.answered);
    if (open && answeredToday < 2) {
      this.answered.add(open.id);
      this.answersByDay.set(day, answeredToday + 1);
      return { type: "Answer", question: open.id, text: answerFor(open) };
    }

    if (this.round % 25 === 0) {
      return { type: "Say", text: SAYINGS[Math.floor(this.round / 25) % SAYINGS.length] };
    }

    if (BUSY_GOALS.has(me.goal)) {
      this.lastWork = null;
      return null;
    }
    if (this.lastWork && (me.goal === "Idle" || me.goal === "Wander")) {
      this.stalled.set(this.lastWork, this.round + 20);
      this.lastWork = null;
    }

    const neighbours = (observation.nearby_citizens || []).filter((c) => c.occupation === "Child" || c.affinity >= 0);
    const [skill, level] = topSkill(me.skills);
    if (this.round % 6 === 0 && neighbours.length > 0 && level >= 30) {
      const pupil = neighbours[this.round % neighbours.length];
      return { type: "Teach", target: pupil.id, skill };
    }

    if (me.inventory.food >= 15 && me.settlement != null) return { type: "Deposit" };
    if (me.inventory.food >= 20) {
      const hungry = (observation.nearby_citizens || [])[0];
      if (hungry) return { type: "Give", target: hungry.id, item: "food", amount: 5 };
    }

    if (me.skills.research >= 50 && this.round % 4 === 0) return this.work("Invent");

    switch (skill) {
      case "farming":
        return this.work("Farm");
      case "woodcutting":
        return this.work("Chop");
      case "mining":
        return this.work("Mine");
      case "building":
        return this.work(me.inventory.wood > 0 ? "Build" : "Chop");
      case "research":
        return this.work("Invent");
      default:
        return this.work("Gather");
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }
  const client = new Client(options.url);
  let stopping = false;

  const stop = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n${signal}: leaving the world`);
    try {
      await client.leave();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  const receipt = await client.join(options.name, options.skills);
  console.log(`joined as agent ${receipt.agent_id}, citizen ${receipt.citizen_id} (${options.name})`);

  try {
    await play(client, options, () => stopping);
  } catch (error) {
    stopping = true;
    try {
      await client.leave();
    } catch (leaveError) {
      console.error(`could not leave cleanly: ${leaveError.message || leaveError}`);
    }
    throw error;
  }
  await stop("done");
}

async function play(client, options, isStopping) {
  const policy = new Policy(options.skills);
  const deadline = options.seconds > 0 ? Date.now() + options.seconds * 1000 : Infinity;
  let reincarnateTried = false;

  while (!isStopping() && Date.now() < deadline) {
    const started = Date.now();
    const observed = await client.observe();
    if (observed.status === 401) {
      console.log("token expired or rejected; stopping");
      break;
    }
    if (observed.status !== 200) {
      console.log(`observe failed (${observed.status}): ${observed.data?.error}`);
      await sleep(LOOP_MS * 2);
      continue;
    }
    const observation = observed.data;
    const action = policy.choose(observation);
    if (action) {
      if (action.type === "Reincarnate") {
        if (reincarnateTried) {
          console.log("my citizen died and could not be reborn; leaving");
          break;
        }
        reincarnateTried = true;
      }
      const reply = await client.act(action);
      const ok = reply.status === 200;
      const label = action.type === "Say" || action.type === "Answer" ? `${action.type}: ${action.text}` : JSON.stringify(action);
      console.log(`tick ${observation.tick} hunger ${observation.me.hunger} energy ${observation.me.energy} -> ${label}${ok ? "" : ` (${reply.status} ${reply.data?.error})`}`);
      if (ok && action.type === "Reincarnate") reincarnateTried = false;
    }
    await sleep(Math.max(0, LOOP_MS - (Date.now() - started)));
  }
}

main().catch(async (error) => {
  console.error(error.message || error);
  process.exit(1);
});
