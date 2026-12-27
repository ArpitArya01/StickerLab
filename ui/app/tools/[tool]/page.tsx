import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ToolPage from "@/components/tools/ToolPage";
import { getTool, TOOLS } from "@/lib/tools";

type Props = { params: Promise<{ tool: string }> };

export function generateStaticParams() {
  return TOOLS.map((tool) => ({ tool: tool.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = getTool((await params).tool);
  return tool ? { title: tool.title, description: tool.description } : {};
}

export default async function ToolRoute({ params }: Props) {
  const tool = getTool((await params).tool);
  if (!tool) notFound();
  return <ToolPage slug={tool.slug} />;
}
