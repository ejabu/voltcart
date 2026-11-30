export default function Stars({ rating }) {
  const full = Math.round(rating);
  return (
    <span className="stars" aria-label={`Rated ${rating} out of 5`}>
      {'★'.repeat(full)}<span className="stars-off">{'★'.repeat(5 - full)}</span>
      <span className="muted small"> {rating.toFixed(1)}</span>
    </span>
  );
}
