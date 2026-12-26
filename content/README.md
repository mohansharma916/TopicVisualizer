# Writing a lesson

A lesson is one file. The player, page, search, sitemap and share image are built from it.

1. Create `content/<subject>/<slug>.ts` and export `lesson`. `algorithms/two-pointers.ts` is a good one to copy.
2. Add it to the list in `lib/lessons.ts`. The order there is the teaching order, and decides the previous and next lessons. The first lesson of a subject also needs that subject's text in `lib/subjects.ts`.
3. Run `pnpm test`, then look at every step with `pnpm dev`.

## Steps

- Use 6 to 12 steps, with one idea each and fewer than 60 words.
- Start with a problem, not a definition.
- Show the slow or obvious way first, so the learner sees why the idea is needed.
- Include a step where the idea fails or costs something, and end with a recap.
- For algorithms, run the real algorithm, record what it does, and turn that record into steps. Never write the pictures by hand: they will disagree with the code sooner or later.
- For system design, write the steps by hand, but let a small model work out the numbers and where things go.
- If numbers are examples, such as 50 ms for a database, say so.
- Write for someone who has never seen the topic. Use the same word for the same thing every time.

## Pictures

A scene lists everything on screen. The player works out the movement between two scenes by comparing ids.

- **Same thing, same id.** It then moves instead of vanishing and coming back.
- **A new arrow needs a new id.** Name arrows after both ends, such as `n1>n2`. An arrow that keeps its id but points elsewhere jumps.
- `x` runs down and to the right, `y` down and to the left, and `z` up. For trees and graphs, `spot(across, down)` in `kit.ts` is easier.
- Machines come from `machines.ts`: server, database, cache, load balancer, gate, router and phone. Give one `down: true` and it shakes and goes dark. The buttons under the picture name each kind and say what it does, so never use a machine for something it is not.
- `load` shows how busy a machine is, and `traffic()` draws a line with a steady stream. Use them only when the step gives the numbers or speaks of many requests, not when it follows a single one.
- **A message has a `host`**, the machine it rests at. When its host changes, it travels there along the lines of the scene, so draw a line for every way it must take. A new message also needs `from`, the machine that sends it.
- Tall blocks hide what is behind them. Leave room, or keep them low.
- Set `focus` when things come and go, so the camera stays still.
- Colours: yellow is waiting, red is being looked at, green is done, pale blue is out of play. Change the height or add a pointer as well, because not everyone can tell the colours apart.

`kit.ts` has rows, empty cells, place numbers, nodes, lines, bars, pointers and input checks. Use those first, and add to them when two lessons need the same thing.

## Learners' own values

List the fields in `input` and export `build`, which returns steps or an error message. The message should say what to type instead.

## A system that runs live

Set `live: true` and export `live` when it is worth letting learners break something themselves: `load-balancing.ts` is a good one to copy. It has a start, a `next` that works out what happens in the next moment, and a `show` that turns that into a picture and a text. Keep the text the same until something new happens, because screen readers read out each change. Tell learners in the last step that it is there.

## Finding the lesson

- `keywords`: other words people would type for this topic, such as `bfs` for Breadth-First Search. Site search uses them.
- `related`: one to three lessons worth reading next, each with a short reason.

## What the tests check for you

Repeated ids, arrows to missing blocks, messages with no line to travel along, hidden numbers, text length, code lines that do not exist or do not fit, search title and description, that related lessons exist, and that the suggested values work.

They cannot check whether it is true or clear. Check facts against a textbook or specification, test the algorithm and the printed code, and ask someone new to the topic to explain it back.

## Protocol lessons

Tell the lesson with `story()` from `network.ts`: each `step()` may add packets, and the map, the packet table and the sequence view all come from that one list. Build the bytes with `packets.ts`, never by hand. `tests/packets.test.ts` compares the builder with recordings by others and checks lengths and checksums in every lesson. Use addresses from the example ranges only.

## Electronics lessons

Never write a voltage or current by hand: `lib/circuit.ts` works them out. Give `input` a `range` to make sliders. They call `build` while the learner drags, and every step is computed again, so write texts that stay true over the whole range. The number of steps must not change. `circuits.ts` has the parts and the wires, whose dots move with the current. The schematic view is drawn from the same scene: give each part a `facing`, the way current goes through it, and each resistor its `ohms`, for its coloured rings. The parts are drawn in `lib/parts.ts`.

## Security lessons

Tell them from the side of the defender: how the attack works, why it was possible, what closes the hole, and a second wall. Show attacks only on the made-up systems of the lesson, never against real products or addresses, and never more than is needed to understand the defence. Whatever belongs to the attacker is red. `security.ts` has `theatre()` for the machines, `note()` for messages with words on them, and tables. Fingerprints, codes and keys must be real: `tests/security.test.ts` calculates them again, and compares the small SQL model with a real database.

## AI lessons

`tests/ai.test.ts` runs the small models of the lessons: the tokenizer, the word game, the searches, the agent loop and the graph. Say when something is made up or simpler than the real thing. Numbers about real tokenizers and names from LangChain and LangGraph go out of date: look them up in the official documentation, run the printed code with the current version, and say in the lesson which version it was. `ai.ts` has the block for an LLM, which is a program and not a machine.

## Questions

Every lesson has `questions`, each asked at the step with the title `after`. Ask about what the next step shows, never about what this step already says. Two or three short answers, one of them right, and a reason that is worth reading. Put the right answer in a different place each time.

## Pages beside the lessons

- `practice.ts`: a page of questions and challenges for each subject. Run printed solutions before you publish them.
- `comparisons.ts`: two things side by side. `compared` names the lessons shown below the tables.
- `cheatsheets.ts`: everything about one question on one page.

`lib/extras.ts` puts all of them on the home page, the subject pages, the lessons and the sitemap.
