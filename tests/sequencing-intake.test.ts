import { createHash } from 'node:crypto';
import { createSequencingStore, openSequencingOrder, receiveResultFile, verifyChecksum } from '../src/sequencing-intake';
import { T0 } from './fixtures';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const tumor = 'VCF tumor variants ...';
const normal = 'VCF germline variants ...';
const manifest = { 'tumor.vcf': sha(tumor), 'normal.vcf': sha(normal) };

describe('Sequencing file integrity is verified on receipt @tests:{{FR-04}} @tests:spec-sequencing-intake', () => {
  it('accepts a file whose sha256 matches the manifest', () => {
    const store = createSequencingStore();
    openSequencingOrder(store, 'ORD-1', 'TX-000001-8');
    const r = receiveResultFile(store, { orderId: 'ORD-1', kind: 'TUMOR', fileName: 'tumor.vcf', content: tumor }, manifest, T0);
    expect(r.accepted).toBe(true);
    expect(r.order.accepted.TUMOR?.sha256).toBe(manifest['tumor.vcf']);
  });

  it('rejects a file whose checksum does not match, and keeps the order awaiting results', () => {
    const store = createSequencingStore();
    openSequencingOrder(store, 'ORD-1', 'TX-000001-8');
    const r = receiveResultFile(store, { orderId: 'ORD-1', kind: 'TUMOR', fileName: 'tumor.vcf', content: tumor + 'truncated' }, manifest, T0);
    expect(r.accepted).toBe(false);
    expect(r.reason).toMatch(/Checksum does not match/);
    expect(r.order.status).toBe('AWAITING_RESULTS');
    expect(r.order.rejections).toHaveLength(1);
  });

  it('rejects a file that is not listed in the manifest', () => {
    const store = createSequencingStore();
    openSequencingOrder(store, 'ORD-1', 'TX-000001-8');
    const r = receiveResultFile(store, { orderId: 'ORD-1', kind: 'TUMOR', fileName: 'extra.vcf', content: tumor }, manifest, T0);
    expect(r.accepted).toBe(false);
    expect(r.reason).toMatch(/not listed/);
  });

  it('compares checksums case-insensitively and fails closed when none is given', () => {
    expect(verifyChecksum(tumor, manifest['tumor.vcf'].toUpperCase())).toBe(true);
    expect(verifyChecksum(tumor, undefined)).toBe(false);
  });
});

describe('Order is held until tumor and normal results are both accepted @tests:{{FR-05}} @tests:spec-sequencing-intake', () => {
  it('stays on hold with only the tumor result, and is released when the normal result is accepted', () => {
    const store = createSequencingStore();
    openSequencingOrder(store, 'ORD-1', 'TX-000001-8');
    const first = receiveResultFile(store, { orderId: 'ORD-1', kind: 'TUMOR', fileName: 'tumor.vcf', content: tumor }, manifest, T0);
    expect(first.order.status).toBe('AWAITING_RESULTS');
    const second = receiveResultFile(store, { orderId: 'ORD-1', kind: 'NORMAL', fileName: 'normal.vcf', content: normal }, manifest, T0);
    expect(second.order.status).toBe('RESULTS_ACCEPTED');
  });
});
