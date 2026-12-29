/** Where a print job's pictures wait until its office has fetched them. */
export const printFile = (jobId: string, side: 'FRONT' | 'BACK') => `print/${jobId}/${side.toLowerCase()}.png`;
