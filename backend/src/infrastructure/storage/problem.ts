const REASONS: [codes: string[], reason: string][] = [
  [['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidToken', 'ExpiredToken', 'CredentialsProviderError'], 'The file storage refused the key. Check S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, and S3_ENDPOINT if the files are not kept with Amazon.'],
  [['AccessDenied', 'AllAccessDisabled'], "The S3 key isn't allowed to use this bucket. It needs PutObject, GetObject and DeleteObject on the bucket's files, and ListBucket on the bucket. Also check the name in S3_BUCKET."],
  [['NoSuchBucket', 'InvalidBucketName'], 'There is no bucket with the name in S3_BUCKET. If the files are kept with Neon or anyone other than Amazon, S3_ENDPOINT must be set too.'],
  [['PermanentRedirect', 'AuthorizationHeaderMalformed', 'IllegalLocationConstraintException'], "The bucket is in another region. S3_REGION must be the bucket's own region, such as eu-central-1."],
  [['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'TimeoutError'], 'S3 could not be reached. Check S3_REGION, and S3_ENDPOINT if it is set.'],
];

/** Says in plain words why files can't be stored. Never includes a key. */
export function storageProblem(e: unknown): string {
  const { name, code } = e as { name?: string; code?: string };
  const [, reason] = REASONS.find(([codes]) => codes.includes(name ?? '') || codes.includes(code ?? '')) ?? [];
  return reason ?? `The file storage failed (${code ?? name ?? 'no reason given'}).`;
}
