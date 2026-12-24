import type { RetryPolicy } from '@temporalio/common';

export const retry: RetryPolicy = {
  initialInterval: '10 seconds',
  backoffCoefficient: 2,
  maximumInterval: '1 hour',
  nonRetryableErrorTypes: ['NoMatchingRateError'],
};
