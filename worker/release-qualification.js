export const qualificationGateNames = Object.freeze(['windowsGraphicsCapture','hardwareH264Encoding','signedMsi','windows10Vm','windows11Vm','durableObjectBinding','nativeRealtimeTransport']);
// These are publisher-supplied build attestations, not server-side Authenticode verification.
export function releaseQualification(release) {
  const signed = release?.signed === true && release?.msi?.signed === true && /^[a-f0-9]{40,128}$/i.test(release?.publisherThumbprint || '');
  const productionSigned = signed && release?.signingProfile === 'user-supplied';
  const gates = Object.fromEntries(qualificationGateNames.map(name => [name, release?.qualificationGates?.[name] === true]));
  const productionEligible = productionSigned && release?.productionEligible === true && Object.values(gates).every(Boolean);
  return {productionSigned, productionEligible, qualificationGates:gates, signatureVerification: signed ? 'publisher-metadata' : 'unverified'};
}

export function installerPublicationMode(env) {
  const value = env.INSTALLER_PUBLICATION_MODE || 'controlled-test';
  return value === 'production' || value === 'controlled-test' ? value : 'invalid';
}
