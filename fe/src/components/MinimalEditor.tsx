import Editor from './Editor';

function MinimalEditor(props) {
  return (
    <Editor
      {...props}
      toolbar={['fontSize', 'fontColor', 'fontBackgroundColor', 'imageUpload', 'bulletedList', 'numberedList', 'bold', 'italic', 'underline', 'specialCharacters', 'superscript', 'subscript']}
    />
  );
}

export default MinimalEditor;
