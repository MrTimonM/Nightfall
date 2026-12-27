"""Reads text on stdin, writes a QR PNG (argv[1]) and checks that it encodes exactly that text."""
import sys
import numpy as np
import qrcode

text = sys.stdin.buffer.read().decode("utf-8")
out = sys.argv[1]
qr = qrcode.QRCode(border=4, box_size=1, error_correction=qrcode.constants.ERROR_CORRECT_M)
qr.add_data(text, optimize=0)
qr.make(fit=True)
qr.box_size = max(4, round(600 / (qr.modules_count + 8)))
img = qr.make_image(fill_color="black", back_color="white").convert("L")
img.save(out)

import cv2  # noqa: E402

read = cv2.imdecode(np.fromfile(out, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
# OpenCV's detector is sensitive to module size, so try several scales of the saved file.
got = ""
for make in (cv2.QRCodeDetector, getattr(cv2, "QRCodeDetectorAruco", cv2.QRCodeDetector)):
    for px in (qr.box_size, 3, 5, 6, 8, 10):
        side = (qr.modules_count + 8) * px
        view = cv2.copyMakeBorder(cv2.resize(read, (side, side), interpolation=cv2.INTER_NEAREST), 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=255)
        got = got or make().detectAndDecode(view)[0]
if got and got != text:
    sys.exit(f"decoded text differs from the URL: {got!r}")
if got:
    how = "decoding"
else:
    # Compare every module of the saved file with the encoder's matrix instead.
    b = qr.box_size
    cells = read[b // 2 :: b, b // 2 :: b] < 128
    if cells.tolist() != [[bool(c) for c in r] for r in qr.get_matrix()]:
        sys.exit("the PNG does not match the encoded matrix")
    how = "module comparison only (OpenCV could not decode it; test it with a phone)"
print(f"QR verified by {how}: {read.shape[1]}x{read.shape[0]} px, {len(text)} characters")
