# Clock Defense

A projection-mapped arcade game for a brick wall with a round clock and a small shelf. The projector lights the bricks around the real objects; the clock face and shelf stay dark.

**[Play the demo](https://chrisgacek123.github.io/projector-mapping-game/?demo)** (keyboard needed; no projector required)

![Numbered boss asteroids closing in on a clock on a glowing brick wall](docs/screenshot.jpg)

## The game

Asteroids drift toward the clock, and a turret orbits its rim to stop them. The shelf deflects asteroids. On every real hour a boss wave arrives with one big asteroid per hour, each coming from its own number on the clock. Surviving the wave repairs the clock.

**Living Wall** (`L`) wakes the bricks up: they breathe with fake depth shading, veins pulse through the mortar from the clock, and a creature moves behind the wall, lifting bricks as it passes. Hits send ripples and glowing cracks through the bricks.

## The light show

Press `S` for effects without the game ([try it](https://chrisgacek123.github.io/projector-mapping-game/?demo&show)). Each brick becomes a 3D block lit by the clock, with shadows falling away from it. Eight scenes flow into each other: Breathe, Clockwork (follows the real second hand), Tide, Flip, Rain, Vortex, Shuffle and Void. On the hour, the clock sends one shock wave through the wall per strike.

| Key | In the light show |
| --- | --- |
| S | Light show on or off |
| ← → | Previous or next scene |
| Space | Stay on this scene, or go back to changing automatically |
| C | Clock face lit or dark |
| H | Test the hour strike |

Add `?show` to the address to start in the light show.

## Game keys

| Key | Action |
| --- | --- |
| ← → | Rotate the turret |
| Space | Start, fire (hold to keep firing) |
| L | Living Wall on or off |
| W | Replay the wake-up sequence |
| A | Alignment mode |
| F | Fullscreen |
| P | Pause |
| H | Test the current hour's boss wave |
| B | Stand-in wall, for playing without a projector |

## Setting it up on a wall

1. Open `index.html` in a browser on the projector's screen and press `F`. There is nothing to install or build.
2. Press `A`. Drag the circle onto the clock. If the projector sits low or to one side, the clock is an ellipse in the picture: pull the white dots to stretch a side, pull the edge between them to resize, and turn the pink knob to tilt. Then pull the orange ring to the edge of the clock's face, so the light show leaves the frame around it dark.
3. Move each corner of the box so it covers every part of the shelf that the light hits, including the underside when the projector is below it. The top edge of the box then sits where the shelf's shadow ends on the wall. **Add shelf** adds another box, and Backspace removes the selected one.
4. Press `2` and click the four corners of each brick, in any order. `D` duplicates a brick, the arrow keys nudge, and Backspace undoes the last corner.
5. Press `A` again to play.

Positions save automatically in that browser, for that address. Use **Export file** to back them up or move them to another computer. Until bricks are traced, Living Wall uses a sample wall. Keep the projector and window size the same after aligning.

## How it works

Plain JavaScript and one 2D canvas, with no libraries.

- `js/layout.js` stores the traced positions and checks imported files.
- `js/wall.js` runs Living Wall. It turns the gaps between traced bricks into a network, then grows a shortest-path tree through it from the clock; that tree is the veins.
- `js/show.js` is the light show. A scene gives each brick a height, tilt, slide and color; the drawing code turns that into a shaded block.
- `js/game.js` runs the game at a fixed time step.
- `js/align.js` is alignment mode.
- `js/main.js` handles input and drawing. It paints the shelves and the clock's frame black last, and the clock face too unless the light show is using it.
