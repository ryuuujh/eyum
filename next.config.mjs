/** @type {import('next').NextConfig} */
const next_config = {
  devIndicators: false,
  experimental: { serverActions: { bodySizeLimit: 4_400_000 } },
};

export default next_config;
