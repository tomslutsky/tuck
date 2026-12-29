export function TuckMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
    >
      <path d="M1 5Q1 1 5 1H15C15 7.5 7.5 15 1 15ZM15 7V11Q15 15 11 15H7A19 19 0 0 0 15 7Z" />
    </svg>
  )
}

export function TuckLogo() {
  return (
    <span
      dir="ltr"
      role="img"
      aria-label="Tuck"
      className="inline-flex items-center gap-1.5"
    >
      <TuckMark className="size-6" />
      <svg
        aria-hidden="true"
        viewBox="0 0 253 85"
        fill="currentColor"
        className="h-4 w-12"
      >
        <path d="M0 21H10V6L28 1V21H44V36H28V60Q28 68 37 68H44V83H34Q10 83 10 62V36H0Z" />
        <path d="M51 21H69V55C69 64 73 68 81 68S94 63 94 54V21H112V83H95V76C91 81.5 84 84.5 76 84.5C60 84.5 51 74 51 58Z" />
        <path d="M183 42L166 47C164 40 159 36 152 36C143 36 137 43 137 52S143 68 152 68C159 68 164 64 166 57L183 62C179 76 167 84.5 152 84.5C133 84.5 119 71 119 52S133 19.5 152 19.5C167 19.5 179 28 183 42Z" />
        <path d="M190 0H208V46L229 21H251L226 49L253 83H230L211 58L208 61V83H190Z" />
      </svg>
    </span>
  )
}
