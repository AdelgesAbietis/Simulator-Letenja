# game frame: world x = E - E0, z = -(N - N0) in EPSG:3035
E0, N0 = 4704356.4, 2573757.5
X0, Z0, CELL, W, H = -224000.0, -140000.0, 100.0, 4040, 3260
def tf(res):
    from rasterio.transform import from_origin
    return from_origin(E0 + X0, N0 - Z0, res, res)
