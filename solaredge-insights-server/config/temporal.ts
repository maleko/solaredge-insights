import env from '#start/env';

export default {
  address: env.get('TEMPORAL_ADDRESS', 'localhost:7233'),
  namespace: env.get('TEMPORAL_NAMESPACE', 'default'),
};
