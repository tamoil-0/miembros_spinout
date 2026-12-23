import cv2,fitz,json,openpyxl,zipfile,numpy as np
from pathlib import Path
root=Path('test-output')
for i,url in enumerate(json.loads((root/'urls.json').read_text()),1):
    assert url.startswith('https://miembros.spinoutworld.org/spinout/')
    pdf=fitz.open(root/f'{i}.pdf')
    assert len(pdf)==1
    pix=pdf[0].get_pixmap(matrix=fitz.Matrix(8/3,8/3))
    png=cv2.imread(str(root/f'{i}.png'))
    for image in (png,np.frombuffer(pix.samples,np.uint8).reshape(pix.height,pix.width,3)):
        # The reference fits one contact line. Long addresses use two.
        bands=[(1280,1325)] if i==1 else [(1260,1305),(1315,1365)]
        for top,bottom in bands:
            assert (image[top:bottom,144:1010,1]>180).sum()>1000
        qr=image[945:1435,2210:2705]
        decoded=cv2.QRCodeDetector().detectAndDecode(qr)[0]
        assert decoded==url,(decoded,url)
    print(i,'PNG + PDF OK',url)
sheet=openpyxl.load_workbook(root/'test.xlsx').active
assert len(sheet._images)==4 and sheet.max_row==4
assert len(zipfile.ZipFile(root/'test.zip').namelist())>=4
print('Excel + ZIP OK')
