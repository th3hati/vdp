/**
 * Zero-dependency script to grant or revoke Firebase Custom Claim `{ admin: true }`
 * using a Firebase Service Account JSON file.
 *
 * Usage:
 *   node server/set-admin-claim.mjs <path-to-service-account.json> <user-uid> [true|false]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const [, , saPath, targetUid, flagArg = 'true'] = process.argv;

if (!saPath || !targetUid) {
  console.error('Usage: node server/set-admin-claim.mjs <service-account.json> <uid> [true|false]');
  process.exit(1);
}

const isAdmin = flagArg !== 'false' && flagArg !== '0';
const sa = JSON.parse(fs.readFileSync(saPath, 'utf8'));

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

const now = Math.floor(Date.now() / 1000);
const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
const claimSet = base64Url(
  JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })
);
const signingInput = `${header}.${claimSet}`;
const signer = crypto.createSign('RSA-SHA256');
signer.update(signingInput);
const signature = base64Url(signer.sign(sa.private_key));
const assertion = `${signingInput}.${signature}`;

const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }),
});
const tokenData = await tokenRes.json();
if (!tokenRes.ok || !tokenData.access_token) {
  console.error('Failed to get Google OAuth access token:', tokenData);
  process.exit(1);
}

const updateRes = await fetch(
  `https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:update`,
  {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenData.access_token}`,
    },
    body: JSON.stringify({
      localId: targetUid,
      customAttributes: JSON.stringify({ admin: isAdmin }),
    }),
  }
);
const updateData = await updateRes.json();
if (!updateRes.ok) {
  console.error('Failed to update custom claims:', updateData);
  process.exit(1);
}

console.log(`Successfully set admin=${isAdmin} for UID ${targetUid} (project: ${sa.project_id}).`);
console.log('The user should sign out and sign back in (or refresh their ID token) to pick up the new claim.');
