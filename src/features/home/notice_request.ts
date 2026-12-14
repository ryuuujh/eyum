export async function request_home_notice(
  url: string,
  get_token: () => Promise<string | undefined>,
  fetcher: typeof fetch = fetch,
) {
  const token = url === '/api/products/notices' ? await get_token() : undefined;
  return fetcher(url, {
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}
