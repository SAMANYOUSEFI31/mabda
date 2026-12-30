import { useState } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { effectPlacesOf, proposalHasScope, reachOf } from '../../core/effectiveContext';
import { labelOf } from '../../core/nodeTree';
import { listNames } from '../../core/said';
import { Alert, Button, Dialog } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';

const GLOBAL_EFFECT = '\u0000global';
export type ApprovalFields = { section: string; scope: string };
export type ApprovalPlacement = Pick<ContextObject, 'nodeId' | 'reach' | 'effectNodeIds'>;

function knownChoices(proposal: ContextObject, nodes: TreeNode[]) {
  const exists = (id: string) => nodes.some((n) => n.id === id);
  const anchors = effectPlacesOf(proposal);
  return { stored: exists(proposal.nodeId), anchors, scoped: proposalHasScope(proposal) && (reachOf(proposal) === 'global' || anchors.every(exists)) };
}

export function approvalPlacement(proposal: ContextObject, nodes: TreeNode[], fields?: ApprovalFields): ApprovalPlacement | undefined {
  const { stored, scoped } = knownChoices(proposal, nodes);
  const nodeId = stored ? proposal.nodeId : fields?.section;
  if (!nodeId || (!scoped && !fields?.scope)) return;
  const scope = fields?.scope;
  return scoped ? { nodeId, reach: proposal.reach, effectNodeIds: proposal.effectNodeIds } : scope === GLOBAL_EFFECT
    ? { nodeId, reach: 'global', effectNodeIds: [] }
    : { nodeId, reach: 'position', effectNodeIds: scope ? [scope] : [] };
}

export function ProposalPlacementFields({ proposal, nodes, value, onChange }: {
  proposal: ContextObject; nodes: TreeNode[]; value?: ApprovalFields; onChange: (fields: ApprovalFields) => void;
}) {
  const { stored, anchors, scoped } = knownChoices(proposal, nodes);
  const { section = '', scope = '' } = value ?? {};
  return <>
    {stored ? <p className="body">بخش نگهداری: «{labelOf(nodes, proposal.nodeId)}»</p> : <NodePickerField label="بخش نگهداری" nodes={nodes} value={section} onChange={(next) => onChange({ section: next, scope })} />}
    {scoped ? <p className="body">کجا اعمال شود: {reachOf(proposal) === 'global' ? 'کل فضا' : `${listNames(anchors.map((id) => labelOf(nodes, id)))} و زیربخش‌ها`}</p>
      : <NodePickerField label="کجا اعمال شود؟" nodes={nodes} value={scope} onChange={(next) => onChange({ section, scope: next })} extra={[{ value: GLOBAL_EFFECT, label: 'کل فضا' }]} hint="با انتخاب یک بخش، این مورد در آن بخش و زیربخش‌هایش به کار می‌رود." />}
  </>;
}

export function ProposalApproval({ proposal, nodes, replace, onClose, onApprove }: {
  proposal: ContextObject;
  nodes: TreeNode[];
  replace?: boolean;
  onClose: () => void;
  onApprove: (selected: ContextObject) => Promise<boolean>;
}) {
  const [fields, setFields] = useState<ApprovalFields>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const selection = approvalPlacement(proposal, nodes, fields);
  const approve = async () => {
    if (!selection) return;
    setBusy(true); setFailed(false);
    try {
      if (await onApprove({ ...proposal, ...selection })) onClose(); else setFailed(true);
    } finally { setBusy(false); }
  };
  return <Dialog open title={replace ? 'تأیید و جایگزینی پیشنهاد' : 'تأیید پیشنهاد'} description={`«${proposal.title}»`} size="sm" onClose={busy ? undefined : onClose}
    footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" disabled={!selection} loading={busy} onClick={() => void approve()}>تأیید</Button></>}>
    <div className="flex flex-col gap-stack-md">
      {failed && <Alert intent="danger">تأیید نشد. انتخاب‌هایت این‌جا مانده؛ دوباره امتحان کن.</Alert>}
      <ProposalPlacementFields proposal={proposal} nodes={nodes} value={fields} onChange={setFields} />
    </div>
  </Dialog>;
}
