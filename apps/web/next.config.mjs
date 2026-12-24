/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['@superoffice/shared'],
};

export default nextConfig;
