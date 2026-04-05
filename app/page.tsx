"use client";

import { useState, useRef, useCallback, type DragEvent, type ChangeEvent } from "react";

/* ─── Types ─── */
interface ApiError {
  error: string;
  message: string;
  suggestion?: string;
}

/* ─── Simple SQL syntax highlighting ─── */
function highlightSQL(sql: string): string {
  // Order matters – we process comments/strings first so keywords inside them aren't touched.
  const parts: { start: number; end: number; html: string }[] = [];

  // 1. Line comments
  const commentRe = /--.*$/gm;
  let m: RegExpExecArray | null;
  while ((m = commentRe.exec(sql))) {
    parts.push({
      start: m.index,
      end: m.index + m[0].length,
      html: `<span class="sql-comment">${escapeHtml(m[0])}</span>`,
    });
  }

  // 2. Strings
  const stringRe = /'(?:[^'\\]|\\.)*'/g;
  while ((m = stringRe.exec(sql))) {
    if (!overlaps(parts, m.index, m.index + m[0].length)) {
      parts.push({
        start: m.index,
        end: m.index + m[0].length,
        html: `<span class="sql-string">${escapeHtml(m[0])}</span>`,
      });
    }
  }

  // 3. Keywords
  const keywords =
    /\b(BEGIN|COMMIT|INSERT|INTO|VALUES|SELECT|FROM|WHERE|CREATE|TABLE|ALTER|DROP|INDEX|PRIMARY|KEY|FOREIGN|REFERENCES|NOT|NULL|DEFAULT|UNIQUE|CHECK|CONSTRAINT|CASCADE|SET|UPDATE|DELETE|AND|OR|IN|ON|AS|JOIN|LEFT|RIGHT|INNER|OUTER|GROUP|ORDER|BY|HAVING|LIMIT|OFFSET|SERIAL|BIGSERIAL|INTEGER|INT|BIGINT|SMALLINT|VARCHAR|CHAR|TEXT|BOOLEAN|DATE|TIMESTAMP|TIMESTAMPTZ|NUMERIC|DECIMAL|FLOAT|REAL|UUID|JSON|JSONB|IF|EXISTS|SEQUENCE)\b/gi;
  while ((m = keywords.exec(sql))) {
    if (!overlaps(parts, m.index, m.index + m[0].length)) {
      parts.push({
        start: m.index,
        end: m.index + m[0].length,
        html: `<span class="sql-keyword">${escapeHtml(m[0])}</span>`,
      });
    }
  }

  // 4. Function calls like setval(...), pg_get_serial_sequence(...)
  const funcRe = /\b([a-z_][a-z0-9_]*)\s*\(/gi;
  while ((m = funcRe.exec(sql))) {
    const fnStart = m.index;
    const fnEnd = m.index + m[1].length;
    if (!overlaps(parts, fnStart, fnEnd)) {
      parts.push({
        start: fnStart,
        end: fnEnd,
        html: `<span class="sql-function">${escapeHtml(m[1])}</span>`,
      });
    }
  }

  // 5. Numbers
  const numRe = /\b\d+(\.\d+)?\b/g;
  while ((m = numRe.exec(sql))) {
    if (!overlaps(parts, m.index, m.index + m[0].length)) {
      parts.push({
        start: m.index,
        end: m.index + m[0].length,
        html: `<span class="sql-number">${escapeHtml(m[0])}</span>`,
      });
    }
  }

  // Sort by position and build final string
  parts.sort((a, b) => a.start - b.start);

  let result = "";
  let cursor = 0;
  for (const p of parts) {
    if (p.start > cursor) result += escapeHtml(sql.slice(cursor, p.start));
    result += p.html;
    cursor = p.end;
  }
  if (cursor < sql.length) result += escapeHtml(sql.slice(cursor));

  return result;
}

function overlaps(parts: { start: number; end: number }[], s: number, e: number): boolean {
  return parts.some((p) => s < p.end && e > p.start);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ─── Component ─── */
export default function Home() {
  // Input state
  const [inputMode, setInputMode] = useState<"text" | "file">("text");
  const [sqlText, setSqlText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rowCount, setRowCount] = useState("10");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Output state
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState(false);

  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

  /* ─── Handlers ─── */
  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    setFile(f);
  };

  const handleRemoveFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
  }, []);

  const handleDrop = useCallback((e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f && f.name.endsWith(".sql")) {
      setFile(f);
    }
  }, []);

  const canSubmit =
    !loading && ((inputMode === "text" && sqlText.trim().length > 0) || (inputMode === "file" && file !== null));

  const handleGenerate = async () => {
    setLoading(true);
    setResult(null);
    setError(null);
    setCopied(false);

    try {
      const formData = new FormData();
      if (inputMode === "file" && file) {
        formData.append("file", file);
      } else {
        formData.append("sql", sqlText);
      }
      formData.append("rowCount", rowCount || "10");

      const res = await fetch(`${API_URL}/generator/generate`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errBody = await res.json();
        setError(errBody);
      } else {
        const sql = await res.text();
        setResult(sql);
      }
    } catch (err: unknown) {
      setError({
        error: "NETWORK_ERROR",
        message: err instanceof Error ? err.message : "No se pudo conectar con el servidor.",
        suggestion: "Verifica que el backend esté corriendo en " + API_URL,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!result) return;
    const blob = new Blob([result], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "seed.sql";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  /* ─── Computed stats ─── */
  const lineCount = result ? result.split("\n").length : 0;
  const charCount = result ? result.length : 0;

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-content">
          <div className="logo-icon">⚡</div>
          <h1 className="logo-text">
            <span>synData</span>
          </h1>
          <span className="logo-badge">MVP</span>
        </div>
      </header>

      {/* Main */}
      <main className="main-content">
        <div className="hero-text">
          <h1>Genera datos sintéticos para PostgreSQL</h1>
          <p>Pega tu DDL o sube un archivo .sql y obtén INSERTs con integridad relacional al instante.</p>
        </div>

        {/* Input Card */}
        <div className="card">
          <div className="section-label">
            <span className="icon">📝</span>
            Entrada SQL
          </div>

          {/* Toggle */}
          <div className="input-toggle">
            <button
              id="toggle-text"
              className={`toggle-btn ${inputMode === "text" ? "active" : ""}`}
              onClick={() => setInputMode("text")}
              type="button"
            >
              ✏️ Escribir SQL
            </button>
            <button
              id="toggle-file"
              className={`toggle-btn ${inputMode === "file" ? "active" : ""}`}
              onClick={() => setInputMode("file")}
              type="button"
            >
              📁 Subir archivo .sql
            </button>
          </div>

          {/* Text mode */}
          {inputMode === "text" && (
            <textarea
              id="sql-input"
              className="sql-textarea"
              placeholder={`-- Pega tu DDL aquí, por ejemplo:\nCREATE TABLE users (\n  id SERIAL PRIMARY KEY,\n  email VARCHAR(100) UNIQUE NOT NULL,\n  name VARCHAR(80) NOT NULL,\n  created_at TIMESTAMP DEFAULT NOW()\n);\n\nCREATE TABLE orders (\n  id SERIAL PRIMARY KEY,\n  user_id INTEGER REFERENCES users(id),\n  total DECIMAL(10,2) NOT NULL\n);`}
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              spellCheck={false}
            />
          )}

          {/* File mode */}
          {inputMode === "file" && (
            <div
              className={`file-upload-area ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              {!file ? (
                <>
                  <span className="upload-icon">📄</span>
                  <p className="upload-text">
                    Arrastra tu archivo aquí o <strong>haz clic para seleccionar</strong>
                  </p>
                  <p className="upload-hint">Solo archivos .sql</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    id="file-input"
                    accept=".sql"
                    onChange={handleFileChange}
                  />
                </>
              ) : (
                <div className="file-info">
                  <span>✅</span>
                  <span>{file.name}</span>
                  <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>
                    ({(file.size / 1024).toFixed(1)} KB)
                  </span>
                  <button className="file-remove" onClick={handleRemoveFile} type="button">
                    ✕ Quitar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Config row */}
          <div className="config-row">
            <div className="config-field">
              <label htmlFor="row-count">Filas por tabla</label>
              <input
                id="row-count"
                className="row-count-input"
                type="number"
                min="1"
                max="10000"
                value={rowCount}
                onChange={(e) => setRowCount(e.target.value)}
              />
            </div>
            <button
              id="generate-btn"
              className="generate-btn"
              onClick={handleGenerate}
              disabled={!canSubmit}
              type="button"
            >
              {loading ? (
                <>
                  <div className="spinner" />
                  Generando…
                </>
              ) : (
                <>
                  ⚡ Generar INSERTs
                </>
              )}
            </button>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="result-section">
            <div className="error-block">
              <div className="error-header">
                <span className="error-icon">⚠️</span>
                <span className="error-code">{error.error}</span>
              </div>
              <p className="error-message">{error.message}</p>
              {error.suggestion && (
                <div className="error-suggestion">
                  <strong>💡 Sugerencia: </strong>
                  {error.suggestion}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Result */}
        {result && (
          <div className="result-section">
            <div className="card" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "20px 24px 0" }}>
                <div className="result-header">
                  <div className="result-header-left">
                    <div className="section-label" style={{ marginBottom: 0 }}>
                      <span className="icon">✅</span>
                      SQL Generado
                    </div>
                  </div>
                  <div className="result-actions">
                    <button
                      id="copy-btn"
                      className={`action-btn ${copied ? "copied" : ""}`}
                      onClick={handleCopy}
                      type="button"
                    >
                      {copied ? "✓ Copiado" : "📋 Copiar"}
                    </button>
                    <button id="download-btn" className="action-btn" onClick={handleDownload} type="button">
                      💾 Descargar .sql
                    </button>
                  </div>
                </div>
              </div>

              <div className="code-block" style={{ border: "none", borderRadius: 0 }}>
                <pre dangerouslySetInnerHTML={{ __html: highlightSQL(result) }} />
              </div>

              <div style={{ padding: "0 24px 20px" }}>
                <div className="stats-bar">
                  <div className="stat-item">
                    📊 <span className="stat-value">{lineCount}</span> líneas
                  </div>
                  <div className="stat-item">
                    📝 <span className="stat-value">{charCount.toLocaleString()}</span> caracteres
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="footer">
        <p>
          synData — Ingeniería de Software 1 · UAGRM · 2026
        </p>
      </footer>
    </div>
  );
}
