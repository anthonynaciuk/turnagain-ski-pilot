# The detailed area, as whole zoom-10 map tiles ("cells"): one block from Seward and Hatcher Pass across to Thompson
# Pass, plus every cell within 15 miles of the DIY-area weather stations. Keep in step with js/regions.js.
import mercantile
from shapely.geometry import box
from shapely.ops import unary_union
BLOCK = [(x, y) for x in range(86, 99) for y in range(286, 297)]
EXTRA = [(x, 285) for x in (86, 87, 88)] + [(84, 294), (84, 295)] + [(85, y) for y in range(293, 298)] + [(86, 297), (87, 297)] \
    + [(x, y) for x in (82, 83, 84) for y in range(297, 301) if (x, y) != (84, 297)]
CELLS = BLOCK + EXTRA
X0, X1, Y0, Y1 = min(x for x, _ in CELLS), max(x for x, _ in CELLS), min(y for _, y in CELLS), max(y for _, y in CELLS)
SHAPE = unary_union([box(*mercantile.bounds(x, y, 10)) for x, y in CELLS])
BOX = SHAPE.bounds
