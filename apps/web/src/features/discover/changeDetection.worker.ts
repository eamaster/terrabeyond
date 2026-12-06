import { computeBoundedGridChange, type ObservationRasterMetadata } from '@terrabeyond/observation';

self.onmessage = (
  event: MessageEvent<{
    epochA: ObservationRasterMetadata;
    epochB: ObservationRasterMetadata;
    threshold: number;
  }>,
) => {
  const { epochA, epochB, threshold } = event.data;
  const result = computeBoundedGridChange(epochA, epochB, threshold);
  self.postMessage(result);
};
