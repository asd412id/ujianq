import { Component } from 'react';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import CustomEditor from 'ckeditor5-custom-build';
import { relativizeAssetUrls, resolveAssetUrls } from '../utils/Helpers';

type EditorProps = {
  value?: any;
  onChange?: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  toolbar?: any;
  theme?: string;
  [key: string]: any;
};

type EditorState = {
  editorHtml: any;
  disabled: boolean;
};

class Editor extends Component<EditorProps, EditorState> {
  constructor(props: EditorProps) {
    super(props);
    this.state = {
      editorHtml: resolveAssetUrls(props.value),
      disabled: props.disabled ?? false,
    };
    this.handleChange = this.handleChange.bind(this);
  }

  componentDidUpdate(prevProps: EditorProps) {
    if (prevProps.value !== this.props.value) {
      this.setState({ editorHtml: resolveAssetUrls(this.props.value) });
    }
    if (prevProps.disabled !== this.props.disabled) {
      this.setState({ disabled: this.props.disabled ?? false });
    }
  }

  handleChange(event: any, editor: any) {
    const data = editor.getData();
    this.setState({ editorHtml: data });
    this.props.onChange?.(relativizeAssetUrls(data));
  }

  render() {
    const toolbar = this.props.toolbar
      ? { items: this.props.toolbar }
      : { shouldNotGroupWhenFull: true };

    return (
      <CKEditor
        editor={CustomEditor}
        data={this.state.editorHtml}
        onChange={this.handleChange}
        disabled={this.state.disabled}
        placeholder={this.props.placeholder}
        config={{ toolbar }}
      />
    );
  }
}

export default Editor;
