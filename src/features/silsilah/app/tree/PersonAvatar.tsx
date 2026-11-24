/** @jsxImportSource react */
import { isValidAvatarImage } from "./avatar";
import { personAvatarAppearance } from "./personAvatarAppearance";
import type { Person } from "../../shared/types";

export function PersonAvatar({ person, size = 44 }: { person: Person; size?: number }) {
  const appearance = personAvatarAppearance(person.gender);
  return (
    <span
      aria-hidden="true"
      className="person-avatar"
      data-gender={person.gender}
      style={{
        backgroundColor: appearance.fill,
        borderColor: appearance.stroke,
        height: size,
        width: size
      }}
    >
      {isValidAvatarImage(person.photoUrl) ? (
        <img alt="" src={person.photoUrl} />
      ) : (
        <span>{person.displayName.trim().charAt(0).toUpperCase() || "?"}</span>
      )}
    </span>
  );
}

