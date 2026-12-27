import { animatic } from "./animatic.js";
import { boardCompare } from "./board-compare.js";
import { assets } from "./assets.js";
import { boardReview } from "./board-review.js";
import { boardCritique } from "./board-critique.js";
import { board } from "./board.js";
import type { Command } from "../lib/command.js";
import { campaign } from "./campaign.js";
import { concepts } from "./concepts.js";
import { proof } from "./proof.js";
import { critic } from "./critic.js";
import { mix } from "./mix.js";
import { release } from "./release.js";
import { review } from "./review.js";
import { revise } from "./revise.js";
import { library } from "./library.js";
import { direction } from "./direction.js";
import { beats } from "./beats.js";
import { build } from "./build.js";
import { check } from "./check.js";
import { docs } from "./docs.js";
import { doctor } from "./doctor.js";
import { feedback } from "./feedback.js";
import { gateStatus } from "./gate-status.js";
import { init } from "./init.js";
import { compare, restore, score, verdict } from "./iterate.js";
import { licenses } from "./licenses.js";
import { lint } from "./lint.js";
import { mcp } from "./mcp.js";
import { memory } from "./memory.js";
import { motion, strip } from "./motion.js";
import { newProject } from "./new.js";
import { render } from "./render.js";
import { reportCmd } from "./report.js";
import { sheet } from "./sheet.js";
import { similar } from "./similar.js";
import { status } from "./status.js";
import { stills } from "./stills.js";
import { timeline } from "./timeline.js";

/** Every `ct` command, in the order `ct help` lists them. */
export const COMMANDS: Command[] = [
  init,
  newProject,
  concepts,
  board,
  assets,
  boardCritique,
  animatic,
  boardReview,
  boardCompare,
  campaign,
  direction,
  mix,
  review,
  revise,
  library,
  critic,
  proof,
  release,
  build,
  lint,
  check,
  timeline,
  stills,
  sheet,
  strip,
  render,
  motion,
  beats,
  status,
  score,
  compare,
  verdict,
  feedback,
  memory,
  restore,
  reportCmd,
  docs,
  similar,
  licenses,
  gateStatus,
  doctor,
  mcp,
];
