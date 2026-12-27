# The jaali lattice as a tiling cut-out texture: an eight-pointed star in every cell, framed by stone ribs, with a small
# diamond at each cell corner (black is open, white is stone). One tile is one cell; the kit's panels repeat it.
# Usage: python3 make_jaali.py out.png [size]
import sys, numpy as np
from PIL import Image
out = sys.argv[1] if len(sys.argv) > 1 else 'jaali.png'; N = int(sys.argv[2]) if len(sys.argv) > 2 else 256
SS = 4; n = N * SS
y, x = np.mgrid[0:n, 0:n].astype(np.float32); u = (x + 0.5) / n - 0.5; v = (y + 0.5) / n - 0.5
sq = np.maximum(np.abs(u), np.abs(v)); dia = (np.abs(u) + np.abs(v)) / np.sqrt(2)
star = np.minimum(sq, dia)                                                   # an eight-pointed star: two squares overlaid
hole = (star < 0.31) & ~((star > 0.17) & (star < 0.2))                       # the star, with a carved inner star
hole &= ~((np.abs(u) < 0.012) | (np.abs(v) < 0.012) | (np.abs(np.abs(u) - np.abs(v)) < 0.016)) | (star < 0.17)   # ribs through its points
cu = np.abs(np.abs(u) - 0.5); cv = np.abs(np.abs(v) - 0.5)
hole |= ((cu + cv) < 0.2) & (np.abs(cu - cv) > 0.018) & (np.minimum(cu, cv) > 0.016)   # four petals where the cells meet
alpha = np.where(hole, 0.0, 1.0)
alpha = alpha.reshape(N, SS, N, SS).mean(axis=(1, 3))
img = (alpha * 255).astype(np.uint8)   # grey: white is stone, black is open (three reads an alpha map's green channel)
Image.fromarray(img, 'L').save(out); print('JAALI', out, N, 'open', float((alpha < 0.5).mean()))
