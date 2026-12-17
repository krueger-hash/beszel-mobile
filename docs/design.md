# Design: Rings

The approved look. The screens below are the reference; `src/theme/tokens.ts` holds the exact values.

![Dark theme](design/rings-dark.png)
![Light theme](design/rings-light.png)

## Rules

- **Rings** read outside in: CPU, memory, disk, always in their own colour. Those colours mean those metrics everywhere, charts included.
- **Trouble outranks beauty.** A full ring looks like success, so a problem is always marked another way too: down systems get a red outline and empty rings, systems that need attention get an amber outline and the offending value on an amber fill. Both sort to the top, down first.
- **State is never colour alone.** Pair it with words, such as "Down for 12 min".
- **Two layouts for systems**: ring cards, two per row, and a compact list of about ten rows with small rings. A toggle switches and the choice is remembered. Search works in both.
- **The floating bar** is translucent and blurs what scrolls under it on Android 12 and newer; older phones get a nearly solid bar. It is the only blur on screen. Pad scrolling content with `useFloatingBarClearance()`.
- **Themes** follow the phone's setting.
- **Motion** explains a change (a ring moving to a new value) and respects the system's reduced motion setting.
- **Touch targets** are at least 44 dp. Text scales with the system font size without being cut off; only the floating bar caps it, at 1.2, because four labels share one row.

## Words

Sentence case. Say what happened and what to do: "Can't reach this hub. Check the address or your connection." Times are relative while recent ("12 min ago"), otherwise a date.
