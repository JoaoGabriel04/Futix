"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Tailwind width/alignment classes for the cell, e.g. "w-[120px] text-right" */
  className?: string;
};

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  empty?: string;
  onRowClick?: (row: T) => void;
  // pagination (omit for short lists)
  page?: number;
  pageSize?: number;
  total?: number;
  onPage?: (page: number) => void;
}

/** One table for every admin list: header, rows, empty and loading states, and pagination. */
export function DataTable<T>({ columns, rows, rowKey, loading, empty = "Nada encontrado.", onRowClick, page, pageSize, total, onPage }: DataTableProps<T>) {
  const pages = total !== undefined && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border-default bg-bg-surface">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border-default bg-bg-raised">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`px-[var(--space-lg)] py-[var(--space-md)] text-caption-strong text-text-secondary ${c.className ?? ""}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows?.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === "Enter") onRowClick(row); } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                className={`border-b border-border-default last:border-b-0 ${onRowClick ? "cursor-pointer transition-colors hover:bg-bg-raised focus-visible:bg-bg-raised focus-visible:outline-none" : ""}`}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`px-[var(--space-lg)] py-[var(--space-md)] align-middle text-body-regular text-text-primary ${c.className ?? ""}`}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {loading && !rows && <p className="p-[var(--space-xl)] text-center text-body-regular text-text-muted">Carregando...</p>}
      {rows && rows.length === 0 && <p className="p-[var(--space-xl)] text-center text-body-regular text-text-secondary">{empty}</p>}

      {page !== undefined && onPage && total !== undefined && (
        <div className="flex items-center justify-between border-t border-border-default px-[var(--space-lg)] py-[var(--space-sm)] text-caption-regular text-text-secondary">
          <span>{total} {total === 1 ? "resultado" : "resultados"}</span>
          <div className="flex items-center gap-[var(--space-sm)]">
            <button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)} className="flex size-8 items-center justify-center rounded-md border border-border-default text-text-primary disabled:opacity-40">
              <ChevronLeft size={16} />
            </button>
            <span className="tabular-nums">Página {page} de {pages}</span>
            <button type="button" aria-label="Próxima página" disabled={page >= pages} onClick={() => onPage(page + 1)} className="flex size-8 items-center justify-center rounded-md border border-border-default text-text-primary disabled:opacity-40">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
