"use client";

import { useState } from "react";
import { DataTable, type Column } from "../../../../components/admin/DataTable";
import { PageHeader, Pill, fmtDateTime } from "../../../../components/admin/adminUi";
import { useAdminList, type AuditEntry } from "../../../../hooks/useAdmin";

const ACTION_LABEL: Record<string, string> = {
  VERIFY_COMMUNITY: "Verificou comunidade",
  UNVERIFY_COMMUNITY: "Tirou o selo da comunidade",
  REMOVE_COMMUNITY: "Excluiu comunidade",
  RESTORE_COMMUNITY: "Restaurou comunidade",
  REMOVE_ROOM: "Excluiu sala",
  RESTORE_ROOM: "Restaurou sala",
  REMOVE_MATCH: "Excluiu partida",
  RESTORE_MATCH: "Restaurou partida",
};
const TARGET_LABEL: Record<string, string> = { COMMUNITY: "Comunidade", USER: "Jogador", ROOM: "Sala", MATCH: "Partida" };

export default function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useAdminList<AuditEntry>("/admin/audit", { page, pageSize: 25 });

  const columns: Column<AuditEntry>[] = [
    { key: "when", header: "Quando", className: "w-[170px]", render: (a) => fmtDateTime(a.createdAt) },
    { key: "admin", header: "Quem", render: (a) => a.adminName },
    { key: "action", header: "Ação", render: (a) => ACTION_LABEL[a.action] ?? a.action },
    { key: "type", header: "Tipo", render: (a) => <Pill>{TARGET_LABEL[a.targetType] ?? a.targetType}</Pill> },
    { key: "target", header: "Alvo", render: (a) => a.targetLabel ?? <span className="text-text-muted">removido</span> },
  ];

  return (
    <>
      <PageHeader title="Histórico" subtitle="Tudo o que o administrador fez, da ação mais recente para a mais antiga." />
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar o histórico.</p>}
      <DataTable columns={columns} rows={data?.items} rowKey={(a) => a.id} loading={isLoading} empty="Nenhuma ação registrada ainda." page={data?.page ?? page} pageSize={25} total={data?.total ?? 0} onPage={setPage} />
    </>
  );
}
