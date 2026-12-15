declare module '*.png' {
  const url: string;
  export default url;
}

// Stylesheets the catalog imports for their side effect.
declare module '*.css';
declare module '*.webm' {
  const url: string;
  export default url;
}
