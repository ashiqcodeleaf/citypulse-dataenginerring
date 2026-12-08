import { useEffect, useId, useState } from "react";
import { BookOpen, FileText } from "lucide-react";
import mermaid from "mermaid";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DocContent, DocSummary } from "../types";

mermaid.initialize({
  startOnLoad: false,
  theme: "dark",
  securityLevel: "loose",
});

function MermaidDiagram({ chart }: { chart: string }) {
  const rawId = useId();
  const renderId = `mermaid_${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function renderChart() {
      try {
        setFailed(false);
        const result = await mermaid.render(renderId, chart);
        if (!cancelled) setSvg(result.svg);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    renderChart();
    return () => {
      cancelled = true;
    };
  }, [chart, renderId]);

  if (failed) {
    return (
      <pre className="my-4 overflow-x-auto rounded-lg border border-zinc-800 bg-[#090B10] p-3 font-mono text-xs text-zinc-300">
        <code>{chart}</code>
      </pre>
    );
  }

  if (!svg) {
    return (
      <div className="my-4 rounded-lg border border-zinc-800 bg-[#090B10] p-4 font-mono text-xs text-zinc-500">
        Rendering Mermaid diagram...
      </div>
    );
  }

  return (
    <div
      className="my-4 overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#090B10] p-4 [&_svg]:mx-auto [&_svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function DocsViewer() {
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [activeFile, setActiveFile] = useState<string>("08-project-structure-and-storage.md");
  const [doc, setDoc] = useState<DocContent | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadList() {
      const res = await fetch("/api/docs");
      if (!res.ok || cancelled) return;
      const list = (await res.json()) as DocSummary[];
      if (cancelled) return;
      setDocs(list);
      if (list.length > 0 && !list.some((d) => d.filename === activeFile)) {
        setActiveFile(list[0].filename);
      }
    }
    loadList();
    return () => {
      cancelled = true;
    };
  }, [activeFile]);

  useEffect(() => {
    if (!activeFile) return;
    let cancelled = false;
    async function loadDoc() {
      setLoading(true);
      const res = await fetch(`/api/docs/${encodeURIComponent(activeFile)}`);
      if (!res.ok || cancelled) {
        setLoading(false);
        return;
      }
      const data = (await res.json()) as DocContent;
      if (!cancelled) {
        setDoc(data);
        setLoading(false);
      }
    }
    loadDoc();
    return () => {
      cancelled = true;
    };
  }, [activeFile]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
      {/* Document Index */}
      <aside className="rounded-xl border border-zinc-800/80 bg-[#11151E] p-3 lg:sticky lg:top-16 lg:self-start">
        <div className="mb-2.5 flex items-center gap-2 px-2 pt-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <BookOpen className="h-3.5 w-3.5 text-cyan-400" />
          Documentation Guides
        </div>
        <div className="flex flex-col gap-1">
          {docs.map((item) => {
            const selected = item.filename === activeFile;
            return (
              <button
                key={item.filename}
                type="button"
                onClick={() => setActiveFile(item.filename)}
                className={`flex items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  selected
                    ? "bg-cyan-500/12 text-cyan-300 ring-1 ring-cyan-500/30"
                    : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                }`}
              >
                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="line-clamp-2 leading-snug">{item.title}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Rendered Markdown Pane */}
      <article className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#11151E] p-6 sm:p-8">
        {loading || !doc ? (
          <div className="font-mono text-xs text-zinc-500">Loading document...</div>
        ) : (
          <div className="space-y-3 text-sm leading-relaxed text-zinc-300">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
              <code className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs text-cyan-300 ring-1 ring-zinc-800">
                docs/{doc.filename}
              </code>
              <span className="font-mono text-[11px] text-zinc-500">
                Live Markdown + Mermaid Renderer
              </span>
            </div>

            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1 className="mt-2 mb-4 text-2xl font-bold tracking-tight text-zinc-100">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="mt-7 mb-3 border-b border-zinc-800/80 pb-1.5 text-lg font-semibold text-zinc-100">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="mt-5 mb-2 text-base font-semibold text-cyan-300">
                    {children}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="my-2.5 leading-relaxed text-zinc-300">{children}</p>
                ),
                ul: ({ children }) => (
                  <ul className="my-2.5 list-disc space-y-1.5 pl-5 text-zinc-300">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="my-2.5 list-decimal space-y-1.5 pl-5 text-zinc-300">
                    {children}
                  </ol>
                ),
                li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                blockquote: ({ children }) => (
                  <blockquote className="my-3 rounded-r-lg border-l-2 border-cyan-400 bg-cyan-500/8 px-4 py-2.5 text-zinc-200">
                    {children}
                  </blockquote>
                ),
                hr: () => <hr className="my-6 border-zinc-800" />,
                table: ({ children }) => (
                  <div className="my-4 overflow-x-auto rounded-lg border border-zinc-800">
                    <table className="w-full text-left text-xs">{children}</table>
                  </div>
                ),
                thead: ({ children }) => (
                  <thead className="border-b border-zinc-800 bg-[#090B10] font-mono text-[11px] uppercase text-zinc-400">
                    {children}
                  </thead>
                ),
                tbody: ({ children }) => (
                  <tbody className="divide-y divide-zinc-800/60">{children}</tbody>
                ),
                th: ({ children }) => <th className="px-3.5 py-2.5">{children}</th>,
                td: ({ children }) => (
                  <td className="px-3.5 py-2.5 align-top text-zinc-300">{children}</td>
                ),
                a: ({ href, children }) => {
                  const clean = href?.replace(/^\.\//, "").replace(/^docs\//, "") ?? "";
                  if (clean.endsWith(".md") && !clean.startsWith("http")) {
                    const base = clean.split("/").pop() ?? clean;
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveFile(base)}
                        className="font-medium text-cyan-400 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-300"
                      >
                        {children}
                      </button>
                    );
                  }
                  return (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-300"
                    >
                      {children}
                    </a>
                  );
                },
                code: ({ className, children }) => {
                  const text = String(children).replace(/\n$/, "");
                  if (className?.includes("language-mermaid")) {
                    return <MermaidDiagram chart={text} />;
                  }
                  if (className?.includes("language-") || text.includes("\n")) {
                    return (
                      <pre className="my-3 overflow-x-auto rounded-lg border border-zinc-800 bg-[#090B10] p-3.5 font-mono text-xs text-zinc-200">
                        <code>{text}</code>
                      </pre>
                    );
                  }
                  return (
                    <code className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[12px] text-cyan-300 ring-1 ring-zinc-800">
                      {children}
                    </code>
                  );
                },
              }}
            >
              {doc.content}
            </ReactMarkdown>
          </div>
        )}
      </article>
    </div>
  );
}
