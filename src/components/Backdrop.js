// The dimmed page behind a sheet. It fades out when the sheet goes (see useExit)
export const Backdrop = ({ className = 'sheet-backdrop', leaving, onClick }) => (
  <div className={`${className}${leaving ? ` ${className}--leaving` : ''}`} onClick={onClick} />
);
