# Little Grove tree sprites

Each diffuse PNG and its matching normal map use a 256 × 256 canvas. The placement pivot is bottom center at normalized coordinates `[0.5, 1]`. The roots reach the last pixel row, and each canopy keeps its own height within the frame.

The crossing uses mixed stands in the left meadow and near the bench, with a single birch on the hill. To swap a tree in `../scene.json`, use the same base name for the diffuse PNG and its `-normal.png` partner. Keep the layer dimensions, offsets, and `ySign: 1` for these three pairs.
