# The one test area: whole zoom-10 map tiles ("cells") from Turnagain and Hatcher Pass across to Thompson Pass, and south to Seward.
import mercantile
X0, X1, Y0, Y1 = 86, 98, 286, 296
CELLS = [(x, y) for x in range(X0, X1 + 1) for y in range(Y0, Y1 + 1)]
_a, _b = mercantile.bounds(X0, Y0, 10), mercantile.bounds(X1, Y1, 10)
BOX = (_a.west, _b.south, _b.east, _a.north)
