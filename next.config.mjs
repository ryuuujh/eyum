/** @type {import('next').NextConfig} */
const next_config = {
  devIndicators: false,
  experimental: { serverActions: { bodySizeLimit: 11_000_000 } },
};

export default next_config;
