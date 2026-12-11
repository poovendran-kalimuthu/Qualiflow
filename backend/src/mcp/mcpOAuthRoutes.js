import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  authorizeOAuthGet,
  authorizeOAuthPost,
  exchangeOAuthToken,
  getAuthorizationServerMetadata,
  getProtectedResourceMetadata,
  registerOAuthClient,
  revokeOAuthToken,
} from './mcpOAuthController.js';

const router = Router();

const oauthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too_many_requests' },
});

router.use(oauthLimiter);

// RFC 9728 Protected Resource Metadata
router.get('/.well-known/oauth-protected-resource', getProtectedResourceMetadata);
router.get('/.well-known/oauth-protected-resource/mcp', getProtectedResourceMetadata);

// RFC 8414 Authorization Server Metadata (+ OIDC alias)
router.get('/.well-known/oauth-authorization-server', getAuthorizationServerMetadata);
router.get('/.well-known/openid-configuration', getAuthorizationServerMetadata);

// RFC 7591 Dynamic Client Registration
router.post('/oauth/register', registerOAuthClient);

// OAuth 2.1 Authorization + PKCE Consent
router.get('/oauth/authorize', authorizeOAuthGet);
router.post('/oauth/authorize', authorizeOAuthPost);

// Token & Revocation
router.post('/oauth/token', exchangeOAuthToken);
router.post('/oauth/revoke', revokeOAuthToken);

export default router;
