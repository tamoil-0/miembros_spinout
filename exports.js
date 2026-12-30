import { draw } from "./card";
import { url, categories, memberStatus } from "./config";
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const png = (c) => new Promise((resolve) => c.toBlob(resolve));
export async function exportCard(c, m, type) {
  if (type === "png") return download(await png(c), m.member_number + ".png");
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: [1125, 757.5],
  });
  pdf.addImage(c.toDataURL(), "PNG", 0, 0, 1125, 757.5, undefined, "FAST");
  pdf.save(m.member_number + ".pdf");
}
export async function exportAll(records, type) {
  const canvas = document.createElement("canvas");
  if (type === "zip") {
    const { default: Zip } = await import("jszip");
    const z = new Zip();
    for (const m of records) {
      z.file(
        "Credenciales/" + m.member_number + ".png",
        await png(await draw(canvas, m)),
      );
      if (m.photo)
        z.file("Fotos/" + m.member_number + ".jpg", m.photo.split(",")[1], {
          base64: true,
        });
    }
    return download(await z.generateAsync({ type: "blob" }), "SpinOut.zip");
  }
  const { default: Excel } = await import("exceljs");
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet("Membresías", {
    views: [{ state: "frozen", ySplit: 2, xSplit: 2, showGridLines: false }],
  });
  sheet.columns = [15, 26, 38, 24, 16, 16, 28, 38, 32, 22, 16].map((width) => ({
    width,
  }));
  sheet.mergeCells("A1:J1");
  sheet.getCell("A1").value = "   SpinOut    /    Registro de membresías";
  sheet.addRow([
    "Foto",
    "N.º de miembro",
    "Nombre completo",
    "Categoría",
    "Emisión",
    "Estado",
    "Ciudad",
    "Correo",
    "Credencial",
    "Verificación",
    "Válida hasta",
  ]);
  sheet.autoFilter = "A2:K2";
  const thumb = document.createElement("canvas");
  thumb.width = 540;
  thumb.height = 364;
  for (const m of records) {
    const row = sheet.addRow([
      "",
      m.member_number,
      m.full_name,
      categories[m.category],
      m.issued_on,
      memberStatus(m),
      m.city,
      m.email,
      "",
      { text: "Verificar", hyperlink: url(m.member_number) },
      m.expires_on,
    ]);
    thumb.getContext("2d").drawImage(await draw(canvas, m), 0, 0, 540, 364);
    for (const [col, base64, extension, width, height] of [
      [0, m.photo, "jpeg", 80, 80],
      [8, thumb.toDataURL(), "png", 180, 121],
    ]) {
      if (!base64) continue;
      sheet.addImage(book.addImage({ base64, extension }), {
        tl: { col: col + 0.06, row: row.number - 0.91 },
        br: {
          col: col + (col === 0 ? 0.84 : 0.91),
          row: row.number - (col === 0 ? 0.36 : 0.09),
        },
        editAs: "oneCell",
      });
    }
  }
  sheet.eachRow((row, n) => {
    row.height = n === 1 ? 40 : n === 2 ? 28 : 110;
    row.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: {
          argb:
            ["", "FF121318", "FFFFD600"][n] ||
            (n % 2 ? "FFF7F8FA" : "FFFFFFFF"),
        },
      };
      cell.font = {
        name: "Calibri",
        size: n === 1 ? 18 : 11,
        bold: n <= 2 || cell.col === 2,
        color: { argb: n === 1 ? "FFFFD600" : "FF191A22" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: n === 1 ? "left" : "center",
        wrapText: true,
      };
    });
  });
  download(
    new Blob([await book.xlsx.writeBuffer()]),
    "Membresías SpinOut.xlsx",
  );
}
