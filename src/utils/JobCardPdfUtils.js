import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const DEFAULT_PAGE_SIZE = [612, 792];
const MARGIN = 48;
const SIGNATURE_BOX_HEIGHT = 110;
const SIGNATURE_BOX_PADDING = 12;
const MAX_SIGNATURE_ZOOM = 1.6;
const TEXT_COLOR = rgb(0.07, 0.09, 0.15);
const MUTED_COLOR = rgb(0.42, 0.45, 0.5);
const BORDER_COLOR = rgb(0.8, 0.84, 0.88);
const DISCLAIMER_FILL = rgb(0.95, 0.96, 0.96);
const DISCLAIMER_BORDER = rgb(0.9, 0.91, 0.92);
const JOB_CARD_PX_TO_PT = 0.868;
const TITLE_SIZE = 18 * JOB_CARD_PX_TO_PT;
const BODY_SIZE = 11 * JOB_CARD_PX_TO_PT;
const SMALL_SIZE = 10 * JOB_CARD_PX_TO_PT;

const toPdfText = (value) =>
  String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const toSignaturePathData = (paths = []) =>
  paths
    .filter((path) => Array.isArray(path) && path.length > 1)
    .map((path) =>
      path
        .map(
          (point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`
        )
        .join(" ")
    )
    .join(" ");

const wrapText = (text, font, size, maxWidth) => {
  const words = toPdfText(text).split(" ").filter(Boolean);
  const lines = [];
  let line = "";

  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  });

  if (line) {
    lines.push(line);
  }

  return lines.length ? lines : [""];
};

const buildSignedJobCardPdf = async ({
  jobCardBase64,
  title,
  signedOn,
  details = [],
  customer,
  engineer,
  labels,
}) => {
  const pdfDoc = jobCardBase64
    ? await PDFDocument.load(jobCardBase64, { ignoreEncryption: true })
    : await PDFDocument.create();
  const firstPage = pdfDoc.getPageCount() ? pdfDoc.getPage(0) : null;
  const { width, height } = firstPage
    ? firstPage.getSize()
    : { width: DEFAULT_PAGE_SIZE[0], height: DEFAULT_PAGE_SIZE[1] };
  const page = pdfDoc.addPage([width, height]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const contentWidth = width - MARGIN * 2;
  let y = height - MARGIN;

  const drawLine = (
    text,
    { size = BODY_SIZE, bold = false, color = TEXT_COLOR, x = MARGIN } = {}
  ) => {
    page.drawText(toPdfText(text), {
      x,
      y,
      size,
      font: bold ? boldFont : font,
      color,
    });
  };

  drawLine(title, { size: TITLE_SIZE, bold: true });
  y -= 12;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: width - MARGIN, y },
    thickness: 0.75,
    color: BORDER_COLOR,
  });
  y -= 20;

  const visibleDetails = details.filter((detail) => detail && detail.value);

  visibleDetails.forEach(({ label, value }) => {
    const labelText = `${toPdfText(label)}: `;
    const labelWidth = boldFont.widthOfTextAtSize(labelText, BODY_SIZE);
    const lines = wrapText(value, font, BODY_SIZE, contentWidth - labelWidth);
    drawLine(labelText, { bold: true });
    lines.forEach((line, index) => {
      drawLine(line, { x: MARGIN + labelWidth });
      if (index < lines.length - 1) {
        y -= 14;
      }
    });
    y -= 16;
  });

  if (labels.statement) {
    y -= 4;
    wrapText(labels.statement, font, SMALL_SIZE, contentWidth).forEach(
      (line) => {
        drawLine(line, { size: SMALL_SIZE });
        y -= 14;
      }
    );
    y -= 2;
  }

  const drawSignatureBlock = ({
    heading,
    name,
    paths,
    padWidth,
    padHeight,
    note,
  }) => {
    y -= 14;
    drawLine(heading, { bold: true });
    y -= 8;

    const boxTop = y;
    page.drawRectangle({
      x: MARGIN,
      y: boxTop - SIGNATURE_BOX_HEIGHT,
      width: contentWidth,
      height: SIGNATURE_BOX_HEIGHT,
      borderColor: BORDER_COLOR,
      borderWidth: 1,
    });

    const strokes = (paths || []).filter(
      (path) => Array.isArray(path) && path.length > 1
    );
    if (strokes.length) {
      const points = strokes.flat();
      const minX = Math.min(...points.map((point) => point.x));
      const maxX = Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y));
      const maxY = Math.max(...points.map((point) => point.y));
      const inkWidth = Math.max(maxX - minX, 1);
      const inkHeight = Math.max(maxY - minY, 1);
      const availableWidth = contentWidth - SIGNATURE_BOX_PADDING * 2;
      const availableHeight = SIGNATURE_BOX_HEIGHT - SIGNATURE_BOX_PADDING * 2;
      const padScale = Math.min(
        availableWidth / Math.max(padWidth, 1),
        availableHeight / Math.max(padHeight, 1)
      );
      const scale = Math.min(
        availableWidth / inkWidth,
        availableHeight / inkHeight,
        padScale * MAX_SIGNATURE_ZOOM
      );
      const shifted = strokes.map((path) =>
        path.map((point) => ({ x: point.x - minX, y: point.y - minY }))
      );
      page.drawSvgPath(toSignaturePathData(shifted), {
        x: MARGIN + (contentWidth - inkWidth * scale) / 2,
        y: boxTop - (SIGNATURE_BOX_HEIGHT - inkHeight * scale) / 2,
        scale,
        borderColor: TEXT_COLOR,
        borderWidth: 2 / scale,
      });
    } else if (note) {
      const noteLines = wrapText(note, font, BODY_SIZE, contentWidth - 24);
      let noteY = boxTop - 24;
      noteLines.forEach((line) => {
        page.drawText(line, {
          x: MARGIN + 12,
          y: noteY,
          size: BODY_SIZE,
          font,
          color: MUTED_COLOR,
        });
        noteY -= 14;
      });
    }

    y = boxTop - SIGNATURE_BOX_HEIGHT - 16;
    if (note && !strokes.length) {
      y += 2;
      return;
    }
    drawLine(`${labels.name}: ${name || ""}`);
    if (signedOn) {
      const dateText = toPdfText(`${labels.date}: ${signedOn}`);
      drawLine(dateText, {
        x: width - MARGIN - font.widthOfTextAtSize(dateText, BODY_SIZE),
      });
    }
    y -= 18;
  };

  if (engineer) {
    drawSignatureBlock({
      heading: labels.engineerSignature,
      name: engineer.name,
      paths: engineer.paths || [],
      padWidth: engineer.padWidth,
      padHeight: engineer.padHeight,
    });
  }

  if (customer) {
    drawSignatureBlock({
      heading: labels.customerSignature,
      name: customer.name,
      paths: customer.paths || [],
      padWidth: customer.padWidth,
      padHeight: customer.padHeight,
      note: customer.skipReason
        ? `${labels.notSigned}: ${customer.skipReason}`
        : "",
    });
  }

  const disclaimerText = customer?.skipReason
    ? labels.disclaimerEngineerOnly
    : labels.disclaimer;

  if (disclaimerText) {
    const textX = MARGIN + 30;
    const disclaimerLines = wrapText(
      disclaimerText,
      font,
      SMALL_SIZE,
      width - MARGIN - 12 - textX
    );
    const boxHeight = 12 + 12 + 6 + disclaimerLines.length * 12 + 4;
    const boxTop = y + 4;
    page.drawRectangle({
      x: MARGIN,
      y: boxTop - boxHeight,
      width: contentWidth,
      height: boxHeight,
      color: DISCLAIMER_FILL,
      borderColor: DISCLAIMER_BORDER,
      borderWidth: 0.75,
    });
    y = boxTop - 20;
    const iconX = MARGIN + 18;
    const iconY = y + 3.5;
    page.drawCircle({
      x: iconX,
      y: iconY,
      size: 6,
      borderColor: MUTED_COLOR,
      borderWidth: 1,
    });
    page.drawLine({
      start: { x: iconX, y: iconY - 3 },
      end: { x: iconX, y: iconY + 0.8 },
      thickness: 1.2,
      color: MUTED_COLOR,
    });
    page.drawCircle({
      x: iconX,
      y: iconY + 2.8,
      size: 0.75,
      color: MUTED_COLOR,
    });
    drawLine(labels.disclaimerTitle, { bold: true, x: textX });
    y -= 15;
    disclaimerLines.forEach((line) => {
      drawLine(line, { size: SMALL_SIZE, x: textX });
      y -= 12;
    });
  }

  return pdfDoc.saveAsBase64();
};

export { buildSignedJobCardPdf };
