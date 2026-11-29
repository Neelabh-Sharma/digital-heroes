import { PageHeader } from '@/components/common/PageHeader';
import { ProofList } from '@/components/proofs/ProofList';

/** Customer proofs: active (awaiting / changes requested) and history. */
export default function ProofsPage() {
  return (
    <div>
      <PageHeader eyebrow="Proofs" title="Artwork proofs" description="Every job is proofed before printing. Approve a proof to release it to production, or request changes." />
      <ProofList basePath="/dashboard" variant="cards" />
    </div>
  );
}
