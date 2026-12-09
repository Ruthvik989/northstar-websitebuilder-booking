const items = ['IDENTITY', 'DIGITAL DESIGN', 'E-COMMERCE', 'DEVELOPMENT', 'GOOD COLLABORATION'];

export default function Ticker() {
  return (
    <div className="ticker" aria-label="Studio services">
      <div className="ticker-track">
        {[0, 1].map((copy) => (
          <div className="ticker-group" aria-hidden={copy === 1} key={copy}>
            {items.map((item) => <span className="ticker-item" key={item}>{item}<i aria-hidden="true">✳</i></span>)}
          </div>
        ))}
      </div>
    </div>
  );
}
