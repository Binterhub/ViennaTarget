import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getSession } from "@/lib/auth";
import { getJob, listResults } from "@/lib/jobs";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const { id: idRaw } = await ctx.params;
  const id = Number(idRaw);
  const format = new URL(req.url).searchParams.get("format") || "csv";
  const job = await getJob(id);
  if (!job) {
    return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  }

  const results = await listResults(id, { limit: 10000 });
  const headers = [
    "evoid",
    "doctorName",
    "linkType",
    "url",
    "status",
    "httpCode",
    "normalizedError",
    "mime",
    "attempts",
    "checkedAt",
  ];

  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Ergebnisse");
    sheet.addRow(headers);
    for (const row of results) {
      sheet.addRow([
        row.evoid,
        row.doctorName,
        row.linkType,
        row.url,
        row.status,
        row.httpCode,
        row.normalizedError,
        row.mime,
        row.attempts,
        row.checkedAt?.toISOString() ?? "",
      ]);
    }
    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(buffer, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="hcp-job-${id}.xlsx"`,
      },
    });
  }

  const escape = (v: unknown) => {
    const s = v == null ? "" : String(v);
    if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [
    headers.join(";"),
    ...results.map((row) =>
      [
        row.evoid,
        row.doctorName,
        row.linkType,
        row.url,
        row.status,
        row.httpCode,
        row.normalizedError,
        row.mime,
        row.attempts,
        row.checkedAt?.toISOString() ?? "",
      ]
        .map(escape)
        .join(";")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hcp-job-${id}.csv"`,
    },
  });
}
