import { PageHeader } from '@/components/common/PageHeader';
import { ProofList } from '@/components/proofs/ProofList';

/** All proofs across customers, filterable by status; rows open /admin/proofs/:id. */
export default function AdminProofsPage() {
  return (
    <div>
      <PageHeader eyebrow="Operations" title="Proofs" description="Every proof and its approval state. Open a proof to review versions, reply to comments or issue a new version." />
      <ProofList basePath="/admin" variant="table" initialFilter="all" />
    </div>
  );
}
