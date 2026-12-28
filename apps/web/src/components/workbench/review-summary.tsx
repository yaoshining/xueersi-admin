/** 本人确认前逐项核对。正文不截断，保留换行。 */
export function ReviewSummary({
  facts,
  content,
}: {
  facts: [string, string | undefined][];
  content: string;
}) {
  return (
    <div className="review-summary">
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '未提供'}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p>完整作业内容</p>
        <p>{content}</p>
      </div>
    </div>
  );
}
