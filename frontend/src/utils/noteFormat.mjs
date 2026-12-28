// The build data note's format in words, shown in the app and made to be pasted
// into an AI chat that then writes such a note. It describes parseBuildNote
// (buildShared.mjs); colour names and limits come from there.

import { COLOR_FILLS, ELEMENT_FILLS, NOTE_LIMITS as L } from './buildShared.mjs';

// What each colour looks like. The values are the --color-pin-* and --build-fill-* variables.
export const COLOR_LOOKS = { blue: 'blue', red: 'red', green: 'green', yellow: 'amber', purple: 'violet', orange: 'orange' };
export const ELEMENT_LOOKS = {
  fire: 'red-orange', water: 'deep blue', ice: 'pale cyan', lightning: 'bright yellow', earth: 'brown',
  wind: 'teal', nature: 'leaf green', poison: 'magenta', light: 'cream', dark: 'deep violet',
};
const looks = (list, names) => list.map((n) => `- ${n}: ${names[n]}`).join('\n');

export const NOTE_EXAMPLE = `# Attributes
- Might: 10
- Focus: 12
- Crit %: 5%

# Items

## Weapon
- Ember Blade: Might +4, Crit % +2
  Found in the old forge.
- Oak Staff: Focus +6

## Ring
- Quiet Band: Focus +3

# Skills
- Second Wind (Wind): Might +1

## Flame
- Cinder Strike (max 5, Fire): Might +2
  A blow that leaves a burning mark.

## Mind
- Calm Mind (max 3): Focus +1, Crit % +1
`;

export const noteFormatPrompt = () => `Write a "build data file" for Grimoire, a video game journal: the attributes, equipment and skills of a character in one game.

If I have not told you which game and which class or character, ask me first. Then output only the raw markdown of the file, in one code block, with nothing before or after it. If I ask for only some entries, output just those, each still under its "# Items" or "# Skills" heading as well as any "## " heading.

A program reads the file, so follow these rules exactly.

LAYOUT
- Use exactly these three level-1 headings: "# Attributes", "# Items", "# Skills". No title and no other "#" heading: it would be read as an equipment slot type.
- Each entry is one bullet line starting at the left margin: "- ...".
- Lines indented by 2 spaces below an item or skill are its notes or description. The first line that is not indented ends them. Never start an indented line with "#".
- No front matter and no code blocks inside the file.
- Names are plain text: no ":", no bold, italics, backticks, strikethrough or links.
- Names are compared ignoring case and extra spaces. Of two entries with the same name, only the first counts.

# Attributes
- "- Name: value", for example "- Might: 10" or "- Crit %: 5%".
- The value is one number, optionally followed by "%" or a unit of up to ${L.suffix} letters. Give a percentage attribute its "%".
- Names are up to ${L.statName} characters, have no "," or ";" and do not end in a digit or ".".
- List every attribute that any item or skill modifies, or that modifier is not counted.
- Use the game's own names, such as "Strength", "STR" or "Vigour", spelled the same everywhere. The names here are examples only.
- A stat with both flat and "%" modifiers needs two entries, one for each. For a game with a "Defense" stat:
  - Defense: 0
  - Defense %: 0%
- A stat with only "%" modifiers needs only the "%" entry, for example "- Crit %: 0%".
- The value is the character's base value before items and skills. Use 0 when you don't know it.

# Items
- Each equipment slot type is a "## " heading such as "## Weapon" or "## Ring" (up to ${L.slotType} characters), with its items below it. Items above the first "## " heading are ignored.
- "- Item name: modifiers". Names are up to ${L.itemName} characters. Leave out the ":" when there are no modifiers.
- Indented lines are the item's notes.
- An image "![](https://...)" on the item's line or indented below it is the item's icon. Only use image addresses I give you.

# Skills
- "- Skill name (max N, Colour): modifiers". Names are up to ${L.skillName} characters.
- "max N" is the number of ranks, 1 to ${L.maxRank}. Without it the skill has 1 rank.
- The colour is optional and must be one of the names under COLOURS.
- Put nothing else in that bracket. Any other bracket, such as "(Passive)", is read as part of the name.
- Modifiers are per rank.
- Indented lines describe the skill.
- "## " headings such as "## Flame" group the skills below them (up to ${L.slotType} characters). A group only organizes the list: skill names must be unique across all groups. Skills above the first "## " heading have no group.

COLOURS
Element names, each with the colour it shows:
${looks(ELEMENT_FILLS, ELEMENT_LOOKS)}
Plain colours, for skills without an element:
${looks(COLOR_FILLS, COLOR_LOOKS)}
If the game has an element that is not listed (for example time, space or holy), pick one name from these two lists for it, use it for every skill of that element, and name the real element in the skill's description.

MODIFIERS
- "Name +5" or "Name -2", several separated by a comma and a space: "Might +4, Crit % +2".
- Name must be an attribute listed under "# Attributes", spelled the same, or it is not counted. A "%" modifier only counts towards a percentage attribute.
- A number may have decimals and may be followed by "%" or a unit of up to ${L.unit} letters. Numbers go up to ${L.value.toLocaleString('en-US')}.
- Attribute names in modifiers are up to ${L.modifierName} characters, and one modifier is up to ${L.modifier} characters.
- Other text after the ":" is shown as written and is not counted. Put longer effects in the indented lines.

EXAMPLE
\`\`\`markdown
${NOTE_EXAMPLE}\`\`\`
`;
