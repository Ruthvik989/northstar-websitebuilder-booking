type ProjectArtworkProps = {
  variant: 'botanical' | 'house' | 'form';
};

export default function ProjectArtwork({ variant }: ProjectArtworkProps) {
  if (variant === 'botanical') {
    return (
      <svg className="project-illustration" viewBox="0 0 400 380" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="leaf-fill" x1="120" y1="90" x2="270" y2="285" gradientUnits="userSpaceOnUse">
            <stop stopColor="#dce8b4" />
            <stop offset="1" stopColor="#788d5e" />
          </linearGradient>
          <radialGradient id="leaf-glow" cx="0" cy="0" r="1" gradientTransform="matrix(0 145 -145 0 198 174)" gradientUnits="userSpaceOnUse">
            <stop stopColor="#c5d59a" stopOpacity=".5" />
            <stop offset="1" stopColor="#c5d59a" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="200" cy="176" r="133" fill="url(#leaf-glow)" />
        <path d="M201 294c2-66-9-124-41-175m40 145c15-67 42-117 84-151m-84 99c-29-44-63-68-104-72m116 50c38-24 70-32 106-26" stroke="#e4ebcb" strokeOpacity=".78" strokeWidth="2" strokeLinecap="round" />
        <path d="M165 133c-38-3-60-26-63-66 39 1 66 21 73 58m60 33c3-42 28-68 72-77 0 43-21 73-64 84m-90 13c-42 8-73-7-94-43 39-12 73-3 100 29m115-2c39-20 73-15 104 13-34 25-69 27-104 8m-94 48c-36 19-69 13-98-17 33-22 67-23 101-3" fill="url(#leaf-fill)" fillOpacity=".85" stroke="#eff1df" strokeOpacity=".72" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="m160 259-24 67h127l-24-67h-79Z" fill="#c6a988" />
        <path d="M154 276h91m-97 17h103" stroke="#f0ddc5" strokeOpacity=".58" strokeWidth="2" />
        <path d="M183 326h34" stroke="#f4eddd" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round" />
        <circle cx="116" cy="110" r="3" fill="#f3e7c9" />
        <circle cx="302" cy="120" r="2" fill="#f3e7c9" />
      </svg>
    );
  }

  if (variant === 'house') {
    return (
      <svg className="project-illustration" viewBox="0 0 400 380" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="house-arch" x1="119" y1="80" x2="284" y2="327" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f4dfbd" stopOpacity=".95" />
            <stop offset="1" stopColor="#b59a79" stopOpacity=".5" />
          </linearGradient>
          <radialGradient id="house-sun" cx="0" cy="0" r="1" gradientTransform="matrix(0 73 -73 0 266 113)" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f5d6a8" />
            <stop offset="1" stopColor="#f5d6a8" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="266" cy="113" r="74" fill="url(#house-sun)" />
        <circle cx="266" cy="113" r="23" fill="#eed8b7" fillOpacity=".85" />
        <path d="M102 327V179c0-59 44-107 98-107s98 48 98 107v148H102Z" fill="url(#house-arch)" fillOpacity=".18" stroke="#f3e6d0" strokeOpacity=".84" strokeWidth="2" />
        <path d="M129 327V184c0-44 32-79 71-79s71 35 71 79v143" stroke="#f3e6d0" strokeOpacity=".54" strokeWidth="1.5" />
        <path d="M153 327V190c0-29 21-52 47-52s47 23 47 52v137" fill="#f4e9d8" fillOpacity=".13" stroke="#f3e6d0" strokeOpacity=".72" strokeWidth="1.5" />
        <path d="M79 327h246m-218 13h190M102 327l-37 30m260-30 37 30" stroke="#ead7bd" strokeOpacity=".68" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M200 225v102" stroke="#f3e6d0" strokeOpacity=".35" strokeWidth="1" />
        <circle cx="219" cy="262" r="2" fill="#f4e9d8" />
        <path d="M88 128h28m196 24h24" stroke="#f3e6d0" strokeOpacity=".58" strokeWidth="1" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg className="project-illustration" viewBox="0 0 400 380" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="form-front" x1="134" y1="118" x2="241" y2="314" gradientUnits="userSpaceOnUse">
          <stop stopColor="#e4e6d8" stopOpacity=".8" />
          <stop offset="1" stopColor="#aeb6a6" stopOpacity=".16" />
        </linearGradient>
        <linearGradient id="form-side" x1="241" y1="131" x2="317" y2="303" gradientUnits="userSpaceOnUse">
          <stop stopColor="#d8ddd1" stopOpacity=".46" />
          <stop offset="1" stopColor="#778078" stopOpacity=".12" />
        </linearGradient>
      </defs>
      <path d="m113 158 115-65 95 54-116 68-94-57Z" fill="#dfe4d8" fillOpacity=".15" stroke="#edf0e3" strokeOpacity=".8" strokeWidth="1.5" />
      <path d="M113 158v138l94 56V215l-94-57Z" fill="url(#form-front)" fillOpacity=".45" stroke="#edf0e3" strokeOpacity=".78" strokeWidth="1.5" />
      <path d="m207 215 116-68v140l-116 65V215Z" fill="url(#form-side)" stroke="#edf0e3" strokeOpacity=".72" strokeWidth="1.5" />
      <path d="m139 175 68 41v98l-68-41v-98Zm90 48 69-40v88l-69 39v-87Z" stroke="#f2f0e5" strokeOpacity=".64" strokeWidth="1.5" />
      <path d="M139 191 207 231m22 13 69-40m-69 61 69-40m-69 61 69-40" stroke="#f2f0e5" strokeOpacity=".3" strokeWidth="1" />
      <path d="M85 333h233m-206 12h160" stroke="#f2f0e5" strokeOpacity=".56" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="303" cy="104" r="19" stroke="#f2f0e5" strokeOpacity=".4" />
      <path d="M303 74v-9m0 78v-9m30-30h9m-78 0h9" stroke="#f2f0e5" strokeOpacity=".58" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
