'use strict';
// USD per million tokens: [input, 5-minute cache write, 1-hour cache write, cache read, output].
// Source: https://platform.claude.com/docs/en/about-claude/pricing, read on 2026-12-30. A model that is missing gets no price instead of a guess.
const OPUS = [5, 6.25, 10, .5, 25], OPUS5 = [4, 5, 8, .2, 20], SONNET5 = [2, 2.5, 4, .1, 10], SONNET4 = [3, 3.75, 6, .3, 15];
const PRICES = {
  'claude-fable-5-2': [8, 10, 16, .2, 40], 'claude-mythos-5-2': [8, 10, 16, .2, 40], 'claude-fable-5-1': [10, 12.5, 20, .25, 50], 'claude-mythos-5-1': [10, 12.5, 20, .25, 50], 'claude-fable-5': [10, 12.5, 20, 1, 50], 'claude-mythos-5': [10, 12.5, 20, 1, 50],
  'claude-opus-5-6': OPUS5, 'claude-opus-5-5': OPUS5, 'claude-opus-5': OPUS, 'claude-opus-4-8': OPUS, 'claude-opus-4-7': OPUS, 'claude-opus-4-6': OPUS, 'claude-opus-4-5': OPUS,
  'claude-sonnet-5-6': SONNET5, 'claude-sonnet-5-5': SONNET5, 'claude-sonnet-5': [2, 2.5, 4, .2, 10], 'claude-sonnet-4-6': SONNET4, 'claude-sonnet-4-5': SONNET4,
  'claude-haiku-5-5': [.1, .125, .2, .01, .5], 'claude-haiku-4-5': [1, 1.25, 2, .1, 5],
};
const HAIKU_LONG = [.5, .625, 1, .05, 2.5]; // Haiku 5.5 with more than 100,000 tokens of input

/** What one answer costs through the API in USD, or null when the price is not known. */
function priceOf(model, u) {
  const id = String(model || '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, ''), p = PRICES[id]; if (!p || u.speed === 'fast') return null;
  const input = u.input_tokens || 0, read = u.cache_read_input_tokens || 0, write = u.cache_creation_input_tokens || 0, hour = Math.min(write, u.cache_creation?.ephemeral_1h_input_tokens || 0);
  const [i, w5, w1, r, o] = id === 'claude-haiku-5-5' && input + read + write > 1e5 ? HAIKU_LONG : p;
  return (input * i + (write - hour) * w5 + hour * w1 + read * r + (u.output_tokens || 0) * o) / 1e6;
}
module.exports = { priceOf };
