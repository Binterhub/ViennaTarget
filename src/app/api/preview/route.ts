import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { previewSelection } from "@/lib/expertmed";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const body = await req.json();
  try {
    const preview = await previewSelection(body.filters ?? {}, body.linkTypes ?? []);
    return NextResponse.json({
      doctorCount: preview.doctorCount,
      urlCounts: preview.urlCounts,
      totalUrls: preview.totalUrls,
      mock: preview.mock,
      sample: preview.doctors.slice(0, 5).map((d) => ({
        evoid: d.evoid,
        title: d.title,
        firstname: d.firstname,
        lastname: d.lastname,
        city: d.city,
        specialization: d.specialization,
        additionalspecialization: d.additionalspecialization,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Vorschau fehlgeschlagen" },
      { status: 400 }
    );
  }
}
