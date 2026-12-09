/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // exceljs is a Node-only library, and bundling it forces Turbopack to resolve
  // every require in its graph. Its XLSX reader pulls in `unzipper`, which
  // reaches for the optional `@aws-sdk/client-s3` when a caller opens an
  // S3-hosted zip — a path this app never takes, but one that cannot be
  // resolved at build time because the SDK is not installed. Loading the
  // package with a native require leaves its dependency graph to Node.
  serverExternalPackages: ['exceljs'],
};

export default nextConfig;
