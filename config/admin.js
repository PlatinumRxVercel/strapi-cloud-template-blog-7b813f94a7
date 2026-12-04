module.exports = ({ env }) => ({
  auth: {
    secret: env('ADMIN_JWT_SECRET'),
    sessions: {
      // Strapi logs out a tab untouched for one access-token lifetime (default 30 min), losing unsaved edits.
      accessTokenLifespan: 12 * 60 * 60,
      // Must outlast the access token, or the session dies before the tab can renew it (default 2 h).
      idleSessionLifespan: 24 * 60 * 60,
    },
  },
  apiToken: {
    salt: env('API_TOKEN_SALT'),
  },
  transfer: {
    token: {
      salt: env('TRANSFER_TOKEN_SALT'),
    },
  },
  flags: {
    nps: env.bool('FLAG_NPS', true),
    promoteEE: env.bool('FLAG_PROMOTE_EE', true),
  },
});
