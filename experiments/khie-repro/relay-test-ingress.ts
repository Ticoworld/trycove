export async function atRelayIngress(endpoint: string, ingress: string) {
  const [{Libp2p}, {multiaddr}] = await Promise.all([
    import('@ckb-ccc/libp2p'), import('@multiformats/multiaddr'),
  ]);
  const target = await Libp2p.decodePairingEndpoint(endpoint, 'provider');
  const alternate = multiaddr(ingress);
  const expected = alternate.getComponents().find(component => component.name === 'p2p')?.value;
  const rewritten = target.addresses.map(address => {
    const text = address.toString();
    const circuit = text.indexOf('/p2p-circuit/');
    if (!expected || circuit < 0 || !text.slice(0,circuit).endsWith('/p2p/'+expected)) {
      throw new Error('Alternate ingress must use the same relay identity.');
    }
    return multiaddr(alternate.toString()+text.slice(circuit));
  });
  // The checkout and CCC expose different Multiaddr type versions.
  return Libp2p.encodePairingEndpoint(
    new URL(endpoint).origin,
    rewritten as unknown as typeof target.addresses,
    target.secret,
    'provider',
  );
}
