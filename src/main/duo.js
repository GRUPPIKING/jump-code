'use strict';
// Duo mode: several AIs share one request. One plans, one builds, one checks.
// Every step is a normal turn of its account, so limits, switching and the handover work as always.
const ROUNDS = 2; // shortcut: fixed number of repairs, because a checker that is never happy would eat every limit
const MARK = /\s*[*_`]*DUO:\s*(OK|FIX|DONE)\b[*_`.]*\s*$/;

const first = duo => ({ at: duo.plan ? 'plan' : 'build', round: 0 });
/** The step after a finished one, or null when the request is done. changed = the builder did more than look around. */
function next(duo, { at, round }, mark, changed) {
  if (at === 'plan') return mark === 'DONE' ? null : { at: 'build', round };
  if (at === 'build') return duo.check && changed ? { at: 'check', round } : null;
  return mark === 'FIX' && round < ROUNDS ? { at: 'build', round: round + 1 } : null;
}
/** Takes the signal for the app out of an answer. */
function read(text) { const m = MARK.exec(text || ''); return m ? { text: text.slice(0, m.index), mark: m[1] } : { text }; }

const HANDS_OFF = 'Change nothing yourself: do not edit, create or delete files and do not run commands that change something.';
function brief(duo, { at, round }, names) {
  const as = role => `You work in a team of AIs on the request above, and you are the ${role}.`;
  if (at === 'plan') return `[Duo mode] ${as('PLANNER')} ${names.build} will build it afterwards. ${HANDS_OFF} Look around as far as you need to, then answer with a short, clear plan: which files, what to do in which order, pitfalls, and how to tell that it works. It is handed over by itself, so do not ask for approval. If there is nothing to build, for example because it is only a question, answer it completely instead and write "DUO: DONE" as the very last line.`;
  if (at === 'check') return `[Duo mode] ${as('CHECKER')} ${names.build} says the work is finished. ${HANDS_OFF} Look at the real files, compare them with the request${duo.plan ? ' and the plan' : ''}, and run existing tests if that is possible without changing anything. Report only real problems, each with the file and what is wrong, no matters of taste. The very last line must be exactly "DUO: OK" if everything is right, or "DUO: FIX" if something has to be repaired.`;
  if (round) return `[Duo mode] ${as('BUILDER')} ${names.check} checked your work and found the problems written above. Look at each one and repair what is really wrong. If a point is not true, say why in one sentence.`;
  return `[Duo mode] ${as('BUILDER')} ${duo.plan ? `The plan of ${names.plan} is written above. Compare it with the real files, then carry it out completely. Where the plan is wrong, do the right thing and say so briefly.` : 'Do it completely.'}${duo.check ? ` ${names.check} checks your work afterwards.` : ''}`;
}
module.exports = { first, next, read, brief };
