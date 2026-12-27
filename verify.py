import json
import sys
import zipfile
from pathlib import Path

import cv2
import fitz
import numpy as np
import openpyxl


def check_card(root, stem, url, public=False):
    assert url.startswith("https://miembros.spinoutworld.org/spinout/")
    with fitz.open(root / f"{stem}.pdf") as pdf:
        assert len(pdf) == 1
        pix = pdf[0].get_pixmap(matrix=fitz.Matrix(8 / 3, 8 / 3))
    png = cv2.imread(str(root / f"{stem}.png"))
    for image in (png, np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3)):
        assert image.shape == (2020, 3000, 3)
        assert (image[1355:1405, 360:1010, 1] > 180).sum() > 300
        email = image[1460:1515, 144:1010, 1]
        if public:
            assert email.max() < 60
        else:
            assert (email > 180).sum() > 300
        qr = image[945:1435, 2210:2705]
        # OpenCV no reconoce algunos QR válidos a tamaño completo. Probar también reducidos.
        for scale in (1, 0.8, 0.6, 0.5):
            sample = cv2.resize(qr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            decoded = cv2.QRCodeDetector().detectAndDecode(sample)[0]
            if decoded:
                break
        assert decoded == url, (decoded, url)
    print(stem, "PNG + PDF + QR OK")


if len(sys.argv) >= 3:
    stem = sys.argv[3] if len(sys.argv) == 4 else "public"
    check_card(Path(sys.argv[1]), stem, sys.argv[2], public=True)
else:
    root = Path("test-output")
    for i, url in enumerate(json.loads((root / "urls.json").read_text()), 1):
        check_card(root, i, url)
    sheet = openpyxl.load_workbook(root / "test.xlsx").active
    assert len(sheet._images) == 4 and sheet.max_row == 4
    assert len(zipfile.ZipFile(root / "test.zip").namelist()) >= 4
    print("Excel + ZIP OK")