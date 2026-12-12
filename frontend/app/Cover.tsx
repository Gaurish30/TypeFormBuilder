export function Cover({ n }: { n: number }) {
  return (
    <div
      className="cover"
      style={{
        background: [
          "#ffe095",
          "#bdb8ff",
          "#ffb9a4",
          "#b4e4ce",
          "#abcffa",
          "#fac3de",
        ][n],
      }}
    >
      <svg
        viewBox="0 0 160 110"
        fill="none"
        stroke="#20201e"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <g transform={`rotate(${[-12, 9, -8, 7, -9, 10][n]} 80 55)`}>
          {
            [
              <g key="sun">
                {Array.from({ length: 12 }, (_, i) => (
                  <path
                    key={i}
                    transform={`rotate(${30 * i} 80 55)`}
                    d="M80 10v8"
                  />
                ))}
                <circle cx="80" cy="55" r="29" fill="#fff9ea" />
                <path d="M72 46v7m15-7v7M67 60q12 20 26 0" />
              </g>,
              <g key="plane">
                <path fill="white" d="M29 52L128 16 99 90 74 68 57 86 58 61Z" />
                <path d="M58 61l70-45-54 52M57 86l11-23" />
                <path fill="#20201e" d="M58 61l70-45-60 47-11 23Z" />
              </g>,
              <g key="search">
                <path strokeWidth="13" d="M94 69l24 24" />
                <circle cx="72" cy="46" r="31" fill="white" />
                <path d="M50 46q22-26 44 0-22 26-44 0Z" />
                <circle cx="72" cy="46" r="8" fill="black" />
              </g>,
              <g key="chat">
                <path fill="#222" d="M74 77Q54 35 99 35T121 78l4 15-20-10Z" />
                <path fill="white" d="M45 68Q12 19 69 18T82 71L57 82l3-12Z" />
                <path d="M57 42v3m21-3v3m-18 8q7 8 15 0" />
              </g>,
              <g key="letter">
                <rect
                  x="38"
                  y="27"
                  width="84"
                  height="56"
                  rx="5"
                  fill="white"
                />
                <path d="M40 30l40 32 40-32M40 80l28-27m24 0 28 27" />
              </g>,
              <g key="flower" fill="white">
                {Array.from({ length: 8 }, (_, i) => (
                  <ellipse
                    key={i}
                    transform={`rotate(${45 * i} 80 55)`}
                    cx="80"
                    cy="32"
                    rx="11"
                    ry="20"
                  />
                ))}
                <circle cx="80" cy="55" r="15" fill="#222" />
              </g>,
            ][n]
          }
        </g>
        <path d="M20 68v12m-6-6h12m109-41v10m-5-5h10" />
      </svg>
    </div>
  );
}
